import { describe, expect, it } from 'vitest'
import config from '../next.config'

describe('production runtime tracing', () => {
  it('excludes local databases and recovery copies without excluding migrations', () => {
    expect(config.outputFileTracingExcludes?.['/*']).toEqual(['./data/**/*'])
    expect(config.serverExternalPackages).toContain('@electric-sql/pglite')
    expect(config.serverExternalPackages).toContain('pg')
  })
})
