/// <reference types="vite/client" />
import type { TehnaApi } from '../preload/api.ts'

declare global {
  interface Window {
    /** Bridge exposed by preload/index.ts. Missing only when the page runs outside Electron. */
    tehna?: TehnaApi
  }
}

export {}
