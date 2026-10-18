import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('dashboard request-time authentication', () => {
  it('waits for an incoming request before evaluating the layout auth gate', () => {
    const source = readFileSync('app/(app)/layout.tsx', 'utf8')
    expect(source).toMatch(/import\s*\{\s*connection\s*\}\s*from ['"]next\/server['"]/)
    const requestBoundary = source.indexOf('await connection()')
    const authGate = source.indexOf("await requirePageAccess('overview')")
    expect(requestBoundary).toBeGreaterThan(-1)
    expect(authGate).toBeGreaterThan(requestBoundary)
  })
})
