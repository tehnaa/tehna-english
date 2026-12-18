// Draws the app icon (original design: violet speech bubble, "TE" in white)
// and writes build/icon.ico (256, 128, 64, 48, 32, 16 px) and build/icon.png (256 px).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { initWasm, Resvg } from '@resvg/resvg-wasm'

const SIZES = [256, 128, 64, 48, 32, 16]
const OUT = join(process.cwd(), 'build')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B5CF6"/>
      <stop offset="1" stop-color="#5B21B6"/>
    </linearGradient>
  </defs>
  <path fill="url(#g)" d="M64 20H192A48 48 0 0 1 240 68V148A48 48 0 0 1 192 196H118L72 238 80 196H64A48 48 0 0 1 16 148V68A48 48 0 0 1 64 20Z"/>
  <g fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 80H114M82 80V162"/>
    <path d="M196 80H144V162H196M144 121H188"/>
  </g>
</svg>`

/** ICO entry as a 32-bit DIB (BGRA bottom-up + empty AND mask): the most compatible format. */
function dib(rgba: Uint8Array, size: number, premultiplied: boolean): Buffer {
  const maskRow = Math.ceil(size / 32) * 4
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(size * size * 4 + maskRow * size, 20)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = ((size - 1 - y) * size + x) * 4
      const dst = (y * size + x) * 4
      const a = rgba[src + 3]
      const straight = (v: number) =>
        premultiplied && a > 0 && a < 255 ? Math.min(255, Math.round((v * 255) / a)) : v
      pixels[dst] = straight(rgba[src + 2])
      pixels[dst + 1] = straight(rgba[src + 1])
      pixels[dst + 2] = straight(rgba[src])
      pixels[dst + 3] = a
    }
  }
  return Buffer.concat([header, pixels, Buffer.alloc(maskRow * size)])
}

function ico(entries: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * entries.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(entries.length, 4)
  let offset = head.length
  entries.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i
    head.writeUInt8(size >= 256 ? 0 : size, o)
    head.writeUInt8(size >= 256 ? 0 : size, o + 1)
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(data.length, o + 8)
    head.writeUInt32LE(offset, o + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...entries.map((e) => e.data)])
}

await initWasm(readFileSync(join(process.cwd(), 'node_modules/@resvg/resvg-wasm/index_bg.wasm')))

// resvg may hand back premultiplied pixels: probe a half-transparent white pixel to know.
const probe = new Resvg(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="#fff" fill-opacity="0.5"/></svg>',
).render().pixels
const premultiplied = probe[0] < 200

const render = (size: number) => new Resvg(SVG, { fitTo: { mode: 'width', value: size } }).render()

mkdirSync(OUT, { recursive: true })
const entries = SIZES.map((size) => {
  const image = render(size)
  return { size, data: size >= 256 ? Buffer.from(image.asPng()) : dib(image.pixels, size, premultiplied) }
})
writeFileSync(join(OUT, 'icon.ico'), ico(entries))
writeFileSync(join(OUT, 'icon.png'), render(256).asPng())
console.log(`build/icon.ico (${SIZES.join(', ')} px) et build/icon.png écrits.`)
