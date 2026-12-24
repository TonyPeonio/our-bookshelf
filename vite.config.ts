import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => ({
  // The Cloudflare plugin runs the real Worker and a local D1 database inside `npm run dev`.
  plugins: [react(), ...(mode === 'test' ? [] : [cloudflare()])],
  server: { port: 5178, strictPort: true, host: true },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
}))
