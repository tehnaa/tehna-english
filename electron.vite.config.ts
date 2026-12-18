import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import { defaultClientConditions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { contentSecurityPolicy, ISOLATION_HEADERS } from './electron/shared.ts'

export default defineConfig({
  main: {
    // onnxruntime-node stays outside the bundle (listed in "dependencies"): it loads its own .node file.
    resolve: { alias: { sharp: resolve('electron/stubs/sharp.ts') } },
    build: { rolldownOptions: { input: { index: resolve('electron/main.ts'), 'voice-host': resolve('electron/voice-host.ts') } } },
  },
  preload: {
    // A sandboxed preload cannot be an ES module.
    build: {
      rolldownOptions: { input: { index: resolve('preload/index.ts') }, output: { format: 'cjs' } },
    },
  },
  renderer: {
    root: 'src',
    // ONNX Runtime must load its own .mjs from /ort/: bundled into our worker, its threads would
    // start our worker script instead of theirs and never finish initialising.
    resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
    build: { rolldownOptions: { input: { index: resolve('src/index.html') } } },
    plugins: [react(), tailwindcss()],
    // Dev server gets the same isolation headers as the app:// protocol, so ONNX can use threads.
    server: {
      headers: {
        ...ISOLATION_HEADERS,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': contentSecurityPolicy(true),
      },
    },
    worker: { format: 'es' },
  },
})
