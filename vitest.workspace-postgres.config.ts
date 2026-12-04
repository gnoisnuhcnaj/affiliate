import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: { environment: 'node', include: ['tests/workspace-postgres.integration.ts'], testTimeout: 30_000, hookTimeout: 60_000, maxWorkers: 1 },
  resolve: { alias: { '@': path.resolve(__dirname, '.'), 'server-only': path.resolve(__dirname, 'tests/helpers/server-only.ts') } },
})
