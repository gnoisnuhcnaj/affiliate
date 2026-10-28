import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const form = readFileSync('components/login-form.tsx', 'utf8')

describe('login realm selection contract', () => {
  it('shows buttons before credentials and starts without a selected realm', () => {
    expect(form).toContain('initialRealm = null')
    expect(form).toContain('>Staff</TabsTrigger>')
    expect(form).toContain('>Creator</TabsTrigger>')
    expect(form).toContain('variant="pill"')
    expect(form).toContain('@/components/motion/tabs')
    expect(form).toContain('Username / Email')
    expect(form).toContain('/livougroup-logo.png')
    expect(form).toContain(': realm && (')
  })
  it('clears credentials and validation on selection and prevents double requests', () => {
    expect(form).toContain("setUsername('')")
    expect(form).toContain("setPassword('')")
    expect(form).toContain('usernameField.reset()')
    expect(form).toContain('passwordField.reset()')
    expect(form).toContain('inFlight.current = true')
    expect(form).not.toMatch(/localStorage|sessionStorage/)
  })
  it('preserves separate APIs and Creator redirect instead of using Staff next', () => {
    expect(form).toContain('/api/auth/login?next=')
    expect(form).toContain("'/api/creator-space/auth/login'")
    expect(form).toContain("realm === 'creator' ? '/creator-space'")
    expect(form).toContain('clearCurrentUserCache()')
    expect(form).toContain('Lupa password? Hubungi pengelola.')
  })
})
