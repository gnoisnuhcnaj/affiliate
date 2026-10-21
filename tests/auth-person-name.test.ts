import { describe, expect, it } from 'vitest'
import { composePersonName, isReservedPersonUsername, personUsernameBase, personUsernameCandidate } from '@/lib/auth/person-name'

describe('invitation person names and stable Username candidates', () => {
  it('requires both name parts and preserves them without guessing legacy names', () => {
    expect(composePersonName({ firstName: ' Budi ', lastName: ' Santoso ' })).toEqual({ firstName: 'Budi', lastName: 'Santoso', name: 'Budi Santoso' })
    for (const input of [{ firstName: '', lastName: 'Santoso' }, { firstName: 'Budi', lastName: ' ' }, { firstName: 12, lastName: 'Santoso' }, { firstName: 'a'.repeat(60), lastName: 'b'.repeat(40) }]) {
      expect(() => composePersonName(input)).toThrow()
    }
  })

  it('uses lowercase full names without whitespace or punctuation, preserving display Unicode', () => {
    const person = composePersonName({ firstName: 'José', lastName: "O'Neil" })
    expect(person.name).toBe("José O'Neil")
    expect(personUsernameBase(person, 'syntheticentropy')).toBe('joseoneil')
    expect(personUsernameCandidate(person, 1, 'syntheticentropy')).toBe('joseoneil2')
  })

  it('keeps collision candidates valid and within the existing 3–20-character constraint', () => {
    for (const person of [{ firstName: 'A', lastName: 'B' }, { firstName: 'a'.repeat(48), lastName: 'b'.repeat(48) }]) {
      const candidates = Array.from({ length: 10 }, (_, index) => personUsernameCandidate(person, index, 'syntheticentropy'))
      expect(new Set(candidates).size).toBe(10)
      for (const candidate of candidates) expect(candidate).toMatch(/^[a-z0-9]{3,20}$/)
    }
  })

  it('uses caller-supplied entropy when transliteration has no ASCII and rejects invalid collisions', () => {
    const person = { firstName: '李', lastName: '明' }
    expect(personUsernameCandidate(person, 0, 'abc123')).toBe('uabc123')
    expect(() => personUsernameBase(person, '')).toThrow()
    expect(() => personUsernameCandidate(person, -1, 'abc123')).toThrow()
    expect(() => personUsernameCandidate(person, 0.5, 'abc123')).toThrow()
    expect(isReservedPersonUsername('admin')).toBe(true)
    expect(isReservedPersonUsername('budisantoso')).toBe(false)
  })
})
