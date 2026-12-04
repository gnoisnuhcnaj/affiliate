import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    // PGlite (embedded Postgres) boots a WASM runtime per instance (~1s);
    // give tests headroom beyond the 5s default.
    testTimeout: 30000,
    hookTimeout: 30000,
    // Each worker holds a PGlite WASM runtime (~200-300MB). On an 8GB machine
    // the default (one worker per core) spends its memory budget on runtimes
    // instead of work: measured peak RSS 1.83GB at 8 workers vs 1.02-1.20GB at
    // 4, with wall time no worse (30-40s vs 31-34s at 2-3 workers).
    maxWorkers: 4,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      'server-only': path.resolve(__dirname, 'tests/helpers/server-only.ts'),
    },
  },
})
