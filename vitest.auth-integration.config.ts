import { defineConfig } from 'vitest/config'
import base from './vitest.config'

// Refuse before workers start. Do not merge include arrays with the full suite.
if (process.env.AUTH_INTEGRATION_APPROVED !== 'isolated-test-target') {
  throw new Error('Isolated Auth target approval missing; no integration requests were sent')
}

export default defineConfig({
  resolve: base.resolve,
  test: { environment: 'node', include: ['tests/auth-live.integration.ts'], maxWorkers: 1,
    fileParallelism: false, testTimeout: 60_000, bail: 1 },
})
