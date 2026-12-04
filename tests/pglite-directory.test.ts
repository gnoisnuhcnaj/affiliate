import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { pgliteDirectory } from '@/lib/pglite-directory'

describe('local database directory selection', () => {
  it('preserves the normal local database unless explicitly overridden', () => {
    expect(pgliteDirectory(process.cwd())).toBe(path.join(process.cwd(), 'data', 'pg'))
    expect(pgliteDirectory(process.cwd(), '')).toBe(path.join(process.cwd(), 'data', 'pg'))
  })
  it('supports an isolated absolute pilot directory without changing the default', () => {
    const isolated = path.join(process.cwd(), '.scratch', 'synthetic-pilot', 'pg')
    expect(pgliteDirectory(process.cwd(), isolated)).toBe(isolated)
    expect(pgliteDirectory(process.cwd())).not.toBe(isolated)
  })
  it('refuses relative paths and filesystem roots', () => {
    expect(() => pgliteDirectory(process.cwd(), '../pg')).toThrow(/absolut/)
    expect(() => pgliteDirectory(process.cwd(), path.parse(process.cwd()).root)).toThrow(/root/)
  })
})
