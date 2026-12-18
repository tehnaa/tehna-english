// Writes licenses/THIRD-PARTY.txt: the license of every library the app ships, with the packages
// they depend on. Run before each build (npm run build), so the list follows the dependencies.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** What the installer contains besides Electron (whose licenses electron-builder adds itself). */
const ROOTS = [
  'react', 'react-dom', 'react-router', 'zustand', 'dexie', 'zod', 'motion', 'recharts', 'lucide-react', 'ts-fsrs',
  '@fontsource/inter', '@fontsource/sora', '@huggingface/transformers', 'kokoro-js', 'phonemizer',
  'onnxruntime-node', 'onnxruntime-common', '@ricky0123/vad-web', 'cmu-pronouncing-dictionary',
]
/** Imported by transformers but never shipped: replaced by electron/stubs/sharp.ts. */
const NOT_SHIPPED = new Set(['sharp'])

const MIT_MICROSOFT = `MIT License

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

/** Licenses of files inside those packages that their package.json does not say. */
const EXTRA: Record<string, string> = {
  // ONNX Runtime ships no license file in its npm packages: https://github.com/microsoft/onnxruntime
  'onnxruntime-common': MIT_MICROSOFT,
  'onnxruntime-node': MIT_MICROSOFT,
  'onnxruntime-web': MIT_MICROSOFT,
  phonemizer:
    'Contient eSpeak NG compilé en WebAssembly, sous licence GPL-3.0-or-later (texte complet : licenses/GPL-3.0.txt).\nSources : https://github.com/espeak-ng/espeak-ng et https://github.com/xenova/phonemizer.js',
  '@ricky0123/vad-web': 'Contient le modèle Silero VAD (MIT, Silero Team) : https://github.com/snakers4/silero-vad',
  'kokoro-js': 'Les voix (voices/*.bin) viennent de Kokoro-82M (Apache-2.0, hexgrad) : https://huggingface.co/hexgrad/Kokoro-82M',
  'cmu-pronouncing-dictionary': 'Contient le CMU Pronouncing Dictionary (licence BSD, Carnegie Mellon University).',
}

const root = process.cwd()
const pkgDir = (name: string) => join(root, 'node_modules', name)
const seen = new Map<string, { version: string; license: string; text: string }>()

function visit(name: string): void {
  if (seen.has(name) || NOT_SHIPPED.has(name) || name.startsWith('@img/')) return
  const dir = pkgDir(name)
  if (!existsSync(join(dir, 'package.json'))) return
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    version: string
    license?: string | { type: string }
    dependencies?: Record<string, string>
  }
  const file = readdirSync(dir).find((entry) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(entry))
  const license = typeof pkg.license === 'object' ? pkg.license.type : (pkg.license ?? 'voir le paquet')
  seen.set(name, { version: pkg.version, license, text: file ? readFileSync(join(dir, file), 'utf8').trim() : '' })
  for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency)
}

for (const name of ROOTS) visit(name)

const blocks = [...seen.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, { version, license, text }]) =>
    [`${name} ${version} (${license})`, EXTRA[name], text || `Licence ${license}, voir https://www.npmjs.com/package/${name}`]
      .filter(Boolean)
      .join('\n\n'),
  )
const header = `Composants tiers inclus dans Tehna English (${seen.size} paquets).
Electron et Chromium : voir LICENSE.electron.txt et LICENSES.chromium.html à côté de l'appli.
Les modèles (voix, écoute, traduction, prof) sont téléchargés au premier lancement : voir NOTICE.md.`
writeFileSync(join(root, 'licenses', 'THIRD-PARTY.txt'), `${header}\n\n${blocks.join(`\n\n${'='.repeat(72)}\n\n`)}\n`)
console.log(`licenses/THIRD-PARTY.txt : ${seen.size} paquets.`)
