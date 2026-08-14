import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // PGlite (embedded Postgres) boots a WASM runtime per instance (~1s);
    // give tests headroom beyond the 5s default.
    testTimeout: 30000,
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
})
