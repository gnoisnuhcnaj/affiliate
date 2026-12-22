import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import config from '../next.config'
import manifest from '../package.json'

it('uses the default Next.js bundler in development and Docker builds', () => {
  expect(manifest.scripts.dev).toBe('next dev')
  expect(manifest.scripts.build).toBe('next build')
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
  expect(dockerfile).toMatch(/^RUN (?:.*&&\s*)?pnpm build$/m)
  expect(config.webpack).toBeUndefined()
  expect(config.typescript?.ignoreBuildErrors).not.toBe(true)
})

describe('production runtime tracing', () => {
  it('excludes local databases and recovery copies without excluding migrations', () => {
    expect(config.outputFileTracingExcludes?.['/*']).toEqual(['./data/**/*'])
    expect(config.serverExternalPackages).toContain('@electric-sql/pglite')
    expect(config.serverExternalPackages).toContain('pg')
  })
})
