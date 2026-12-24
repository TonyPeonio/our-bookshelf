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
    // Everything this first visit loaded arrived before the helper was awake. Ask it to keep those files too.
    const { active } = await navigator.serviceWorker.ready
    active?.postMessage({ keep: performance.getEntriesByType('resource').map((r) => r.name) })
  })
}
