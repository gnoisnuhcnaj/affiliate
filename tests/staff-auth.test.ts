import { describe, expect, it } from 'vitest'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername, verifyPasswordHash } from '@/lib/staff-auth'

describe('hashPassword / verifyPasswordHash', () => {
  it('roundtrips a correct password', () => {
    const stored = hashPassword('password123')
    expect(stored.startsWith('scrypt$')).toBe(true)
    expect(verifyPasswordHash('password123', stored)).toBe(true)
  })

  it('rejects a wrong password', () => {
    const stored = hashPassword('password123')
    expect(verifyPasswordHash('Password123', stored)).toBe(false)
    expect(verifyPasswordHash('', stored)).toBe(false)
  })

  it('produces a distinct salt per hash', () => {
    const a = hashPassword('same-password')
    const b = hashPassword('same-password')
    expect(a).not.toBe(b)
    expect(verifyPasswordHash('same-password', a)).toBe(true)
    expect(verifyPasswordHash('same-password', b)).toBe(true)
  })

  it('returns false (never throws) on malformed stored values', () => {
    expect(verifyPasswordHash('x', '')).toBe(false)
    expect(verifyPasswordHash('x', 'plaintext')).toBe(false)
    expect(verifyPasswordHash('x', 'bcrypt$16384$8$1$aa$bb')).toBe(false) // wrong prefix
    expect(verifyPasswordHash('x', 'scrypt$1$2$3')).toBe(false) // too few fields
    expect(verifyPasswordHash('x', 'scrypt$nan$8$1$aa$bb')).toBe(false) // non-numeric params
    expect(verifyPasswordHash('x', 'scrypt$16384$8$1$$bb')).toBe(false) // empty salt
    expect(verifyPasswordHash('x', 'scrypt$16384$8$1$aa$zz')).toBe(false) // invalid hex buffer
  })
})

describe('isValidUsername', () => {
  it('enforces [a-z0-9._-]{3,20} on pre-normalized input', () => {
    expect(isValidUsername('abc')).toBe(true)
    expect(isValidUsername('rin.a_-1')).toBe(true)
    expect(isValidUsername('a'.repeat(20))).toBe(true)
    expect(isValidUsername('ab')).toBe(false) // too short
    expect(isValidUsername('a'.repeat(21))).toBe(false) // too long
    expect(isValidUsername('Rina')).toBe(false) // uppercase — must normalize first
    expect(isValidUsername('ri na')).toBe(false) // space
    expect(isValidUsername('')).toBe(false)
  })
})

describe('isValidPassword', () => {
  it('requires at least 8 characters', () => {
    expect(isValidPassword('12345678')).toBe(true)
    expect(isValidPassword('1234567')).toBe(false)
    expect(isValidPassword('')).toBe(false)
  })
})

describe('normalizeUsername', () => {
  it('trims and lowercases', () => {
    expect(normalizeUsername('  Rina  ')).toBe('rina')
    expect(normalizeUsername('ADMIN')).toBe('admin')
  })
})
