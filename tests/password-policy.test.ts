import { describe, expect, it } from 'vitest'
import { isValidAccountPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { isValidPassword } from '@/lib/staff-auth'

describe('account password policy', () => {
  it('accepts 6 through 256 characters consistently for native and legacy creation', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6)
    expect(MAX_PASSWORD_LENGTH).toBe(256)
    for (const validate of [isValidAccountPassword, isValidPassword]) {
      expect(validate('a'.repeat(5))).toBe(false)
      expect(validate('a'.repeat(6))).toBe(true)
      expect(validate('a'.repeat(256))).toBe(true)
      expect(validate('a'.repeat(257))).toBe(false)
    }
  })
})
