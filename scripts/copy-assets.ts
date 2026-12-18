// Copies the runtime files the app serves itself (never from a CDN) into src/public/:
// the ONNX runtime used by transformers.js, the VAD files with their own runtime, and the voices.
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { ALL_VOICES } from '../src/engines/voices.ts'

const root = process.cwd()
const pub = join(root, 'src', 'public')
const ortOf = (pkg: string) =>
  dirname(createRequire(join(root, 'node_modules', pkg, 'package.json')).resolve('onnxruntime-web'))

function copy(dir: string, names: string[], to: string) {
  mkdirSync(join(pub, to), { recursive: true })
  for (const name of names) copyFileSync(join(dir, name), join(pub, to, name))
}

rmSync(pub, { recursive: true, force: true })
copy(ortOf('@huggingface/transformers'), ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'], 'ort')
copy(ortOf('@ricky0123/vad-web'), ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'], 'vad')
copy(join(root, 'node_modules/@ricky0123/vad-web/dist'), ['vad.worklet.bundle.min.js', 'silero_vad_v5.onnx'], 'vad')
copy(join(root, 'node_modules/kokoro-js/voices'), ALL_VOICES.map((voice) => `${voice}.bin`), 'voices')
console.log(`src/public prêt (${ALL_VOICES.length} voix).`)
