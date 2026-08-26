import { afterEach, describe, expect, it } from 'vitest'
import { credentialsSecretConfigured, decryptSecret, encryptSecret } from '@/lib/crypto'

const SECRET = 'test-secret-for-suite'

function useSecret(value: string | undefined) {
  if (value === undefined) delete process.env.CREDENTIALS_SECRET
  else process.env.CREDENTIALS_SECRET = value
}

afterEach(() => useSecret(undefined))

describe('credentials encryption (ADR-0009)', () => {
  it('roundtrips a password through encrypt/decrypt', () => {
    useSecret(SECRET)
    const stored = encryptSecret('SandiRahasia!42')
    expect(stored).not.toContain('SandiRahasia!42')
    expect(decryptSecret(stored)).toBe('SandiRahasia!42')
  })

  it('uses a versioned iv:tag:ciphertext format', () => {
    useSecret(SECRET)
    const parts = encryptSecret('x').split(':')
    expect(parts[0]).toBe('v1')
    expect(parts).toHaveLength(4)
    expect(parts.every((p) => p.length > 0)).toBe(true)
  })

  it('produces a fresh ciphertext every time (random iv)', () => {
    useSecret(SECRET)
    expect(encryptSecret('same')).not.toBe(encryptSecret('same'))
  })

  it('fails loudly when the key differs (auth tag mismatch)', () => {
    useSecret(SECRET)
    const stored = encryptSecret('secret')
    useSecret('a-different-key')
    expect(() => decryptSecret(stored)).toThrow()
  })

  it('refuses to operate without CREDENTIALS_SECRET instead of falling back', () => {
    useSecret(undefined)
    expect(credentialsSecretConfigured()).toBe(false)
    expect(() => encryptSecret('secret')).toThrow(/CREDENTIALS_SECRET/)
    useSecret(SECRET)
    const stored = encryptSecret('secret')
    useSecret(undefined)
    expect(() => decryptSecret(stored)).toThrow(/CREDENTIALS_SECRET/)
  })
})
