import '@fontsource/alegreya-sc/latin-500.css'
import '@fontsource/averia-sans-libre/latin-400.css'
import '@fontsource/averia-sans-libre/latin-700.css'
import '@fontsource/averia-serif-libre/latin-700.css'
import '@fontsource/barlow-condensed/latin-500.css'
import '@fontsource/im-fell-english/latin-400.css'
import '@fontsource/josefin-sans/latin-600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { Fallen } from './Fallen.tsx'
import { applyMood } from './season.ts'
import { startSync } from './store.ts'
import './styles.css'

/** The name of every little picture, filled in by vite.config.ts. */
declare const ART_FILES: string[]

applyMood()
void startSync()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Fallen>
      <App />
    </Fallen>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', async () => {
    await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {})
    // Everything this first visit loaded arrived before the helper was awake. Ask it to keep those files too,
    // and all the artwork, so nothing is missing the first time it's needed without a connection.
    const { active } = await navigator.serviceWorker.ready
    const artwork = ART_FILES.map((name) => new URL(`art/${name}`, document.baseURI).href)
    active?.postMessage({ keep: [...performance.getEntriesByType('resource').map((r) => r.name), ...artwork] })
  })
}
