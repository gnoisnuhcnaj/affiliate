import { describe, expect, it } from 'vitest'
import { credentialLiterals } from '@/lib/credential-safety'

describe('pre-commit credential literal detection', () => {
  it('does not mistake references, types or schema validators for credential values', () => {
    for (const source of ['password: input.password', 'password: z.string()', 'token: createSessionToken(member.id)', 'password: string', 'refresh_token: refreshToken']) {
      expect(credentialLiterals(source)).toEqual([])
    }
  })
  it('allows explicitly synthetic fixtures and placeholders', () => {
    for (const value of ['synthetic-owner-password', 'change-me-password', 'your-password', '${PASSWORD}', '<password>']) {
      expect(credentialLiterals(`password: '${value}'`)).toEqual([])
    }
  })
  it('blocks quoted password and token values including JSON and suffixed token names', () => {
    for (const key of ['password', 'token', 'access_token', 'refresh_token']) {
      for (const quote of ["'", '"']) {
        const source = `${key}: ${quote}${['accidental', 'literal', 'value'].join('-')}${quote}`
        expect(credentialLiterals(source)).toHaveLength(1)
      }
      const source = JSON.stringify({ [key]: ['accidental', 'literal', 'value'].join('-') })
      expect(credentialLiterals(source)).toHaveLength(1)
    }
  })
})
