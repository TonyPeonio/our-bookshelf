import fs from 'node:fs'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Where the books are saved. `npm run deploy-books` fills this in. */
const BOOKS = process.env.SHELF_BOOKS ?? (JSON.parse(fs.readFileSync(new URL('./shelf.config.json', import.meta.url), 'utf8')) as { books: string }).books

const COVERS = 'https://covers.openlibrary.org https://archive.org https://*.archive.org https://books.google.com https://*.media-amazon.com https://images-na.ssl-images-amazon.com https://*.od-cdn.com'

/** What the finished page may load, and who it may talk to. */
const RULES = [
  "default-src 'self'", `img-src 'self' data: blob: ${COVERS}`, "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:", `connect-src 'self' ${new URL(BOOKS).origin} https://openlibrary.org https://query.wikidata.org`, "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join('; ')
const pageRules: Plugin = {
  name: 'page-rules',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: RULES }, injectTo: 'head-prepend' }],
}

export default defineConfig({
  base: './',
  // Every address is relative, so the site works in a folder such as /our-bookshelf/.
  define: { BOOKS_AT: JSON.stringify(new URL(BOOKS).origin), ART_FILES: JSON.stringify(fs.readdirSync(new URL('./public/art', import.meta.url))) },
  plugins: [react(), pageRules],
  server: { port: 5178, strictPort: true },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
})
