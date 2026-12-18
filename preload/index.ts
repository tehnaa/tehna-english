import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { TehnaApi } from './api.ts'

/** Subscribes to a main-process event; the returned function unsubscribes. */
function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.off(channel, handler)
}

const api: TehnaApi = {
  info: () => ipcRenderer.invoke('app:info'),
  log: (level, scope, message) => ipcRenderer.send('log', level, scope, message),
  files: {
    write: (folder, name, data) => ipcRenderer.invoke('files:write', folder, name, data),
  },
  audioCache: {
    get: (key) => ipcRenderer.invoke('audio-cache:get', key),
    clear: () => ipcRenderer.invoke('audio-cache:clear'),
  },
  voice: {
    load: () => ipcRenderer.invoke('voice:load'),
    speak: (request) => ipcRenderer.invoke('voice:speak', request),
    stop: () => ipcRenderer.invoke('voice:stop'),
  },
  backup: {
    lastAuto: () => ipcRenderer.invoke('backup:last-auto'),
    writeAuto: (json) => ipcRenderer.invoke('backup:write-auto', json),
    exportTo: (json) => ipcRenderer.invoke('backup:export', json),
    importFrom: () => ipcRenderer.invoke('backup:import'),
  },
  models: {
    status: () => ipcRenderer.invoke('models:status'),
    download: (ids) => ipcRenderer.invoke('models:download', ids),
    redownload: (ids) => ipcRenderer.invoke('models:redownload', ids),
    verify: (ids) => ipcRenderer.invoke('models:verify', ids),
    onProgress: (listener) => listen('models:progress', listener),
  },
  ollama: {
    status: () => ipcRenderer.invoke('ollama:status'),
    start: () => ipcRenderer.invoke('ollama:start'),
    pull: (model) => ipcRenderer.invoke('ollama:pull', model),
    onPullProgress: (listener) => listen('ollama:pull-progress', listener),
    chat: (request) => ipcRenderer.invoke('ollama:chat', request),
    onChunk: (listener) => listen('ollama:chunk', listener),
    abort: (id) => ipcRenderer.invoke('ollama:abort', id),
    json: (request) => ipcRenderer.invoke('ollama:json', request),
    openDownloadPage: () => ipcRenderer.invoke('ollama:open-download'),
    install: () => ipcRenderer.invoke('ollama:install'),
    onInstallProgress: (listener) => listen('ollama:install-progress', listener),
  },
  series: {
    register: (file) => ipcRenderer.invoke('series:register', webUtils.getPathForFile(file)),
    exists: (id) => ipcRenderer.invoke('series:exists', id),
  },
  podcasts: {
    fetchEpisode: (request) => ipcRenderer.invoke('podcasts:fetch-episode', request),
  },
  reminders: {
    configure: (config) => ipcRenderer.invoke('reminders:configure', config),
  },
  system: {
    hardware: () => ipcRenderer.invoke('system:hardware'),
    copyText: (text) => ipcRenderer.invoke('system:copy', text),
  },
}

contextBridge.exposeInMainWorld('tehna', api)
