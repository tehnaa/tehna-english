import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import './app/styles.css'

window.addEventListener('error', (event) => {
  window.tehna?.log('error', 'window', String(event.error?.stack ?? event.message))
})
window.addEventListener('unhandledrejection', (event) => {
  window.tehna?.log('error', 'promise', String(event.reason?.stack ?? event.reason))
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
