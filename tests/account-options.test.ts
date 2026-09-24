import { describe, expect, it } from 'vitest'
import { samePlatform, toAccountOptions, usernamesForPlatform, type RegistryAccountRef } from '@/lib/account-options'

/**
 * The picker's account filter, pinned without a database.
 *
 * These rules decide which Akun appear in every picker in the app — the TikTok
 * source on a new Content, the affiliate owners on a product, the backlog
 * dialog. A row that falls out of this filter is not "hidden": it is an account
 * the operator cannot select anywhere while it still looks perfectly healthy on
 * /accounts, which is exactly the bug that prompted these tests.
 */

const account = (partial: Partial<RegistryAccountRef> = {}): RegistryAccountRef => ({
  id: partial.id ?? 'a1',
  username: partial.username ?? 'livougroup',
  platform: partial.platform ?? 'tiktok',
  archivedAt: partial.archivedAt ?? null,
})

describe('toAccountOptions', () => {
  it('keeps accounts whose platform matches', () => {
    expect(toAccountOptions([account()], ['tiktok'])).toHaveLength(1)
  })

  it('matches the platform regardless of letter case', () => {
    // The real case: an account saved as "Tiktok" was invisible to every
    // picker, because the filter compared the string exactly.
    const options = toAccountOptions([account({ platform: 'Tiktok' })], ['tiktok'])

    expect(options).toHaveLength(1)
    expect(options[0]?.name).toBe('livougroup')
  })

  it('still drops a platform that genuinely differs', () => {
    // Case-insensitivity must not become "match anything".
    expect(toAccountOptions([account({ platform: 'shopee' })], ['tiktok'])).toEqual([])
  })

  it('never offers an archived account', () => {
    // ADR-0009: archived Akun are not selectable, whatever their spelling.
    expect(toAccountOptions([account({ archivedAt: '2026-09-01T00:00:00.000Z' })], ['tiktok'])).toEqual([])
    expect(toAccountOptions([account({ platform: 'Tiktok', archivedAt: '2026-09-01T00:00:00.000Z' })])).toEqual([])
  })

  it('returns every unarchived account when no platform is given', () => {
    const rows = [account({ id: 'a1', platform: 'tiktok' }), account({ id: 'a2', platform: 'shopee' })]

    expect(toAccountOptions(rows)).toHaveLength(2)
  })

  it('maps the username into the option name', () => {
    expect(toAccountOptions([account({ username: 'sliceoflivou' })], ['tiktok'])[0]?.name).toBe('sliceoflivou')
  })
})

describe('usernamesForPlatform', () => {
  // A new username can only be born on TikTok. Every other platform copies
  // from it, so the create form offers only usernames that already have an
  // active TikTok Akun and that the chosen platform does not already hold —
  // an archived row included, since it still occupies the unique slot.
  const rows = [
    account({ id: 't1', platform: 'tiktok', username: 'sliceoflivou' }),
    account({ id: 's1', platform: 'shopee', username: 'curatedofcassca' }),
    account({ id: 't2', platform: 'tiktok', username: 'LivouGroup Default' }),
    account({ id: 'th1', platform: 'threads', username: 'LivouGroup Default', archivedAt: '2026-09-01' }),
    account({ id: 't3', platform: 'tiktok', username: 'retired', archivedAt: '2026-09-01' }),
  ]

  it('offers only active TikTok usernames the chosen platform does not have active', () => {
    // curatedofcassca lives on Shopee but has no TikTok Akun, so it is not an
    // identity that can be extended. retired's TikTok row is archived, so it
    // is not a source either. LivouGroup Default's Threads row is archived,
    // which does not count as already having it.
    expect(usernamesForPlatform(rows, 'threads')).toEqual(['LivouGroup Default', 'sliceoflivou'])
  })

  it('still offers a username whose only row on the chosen platform is archived', () => {
    // An archived Akun is not in the way: the server accepts a new one with
    // the same platform and username. Only an active row blocks it.
    expect(usernamesForPlatform(rows, 'threads')).toContain('LivouGroup Default')
  })

  it('offers nothing when the new account is itself TikTok', () => {
    // TikTok is where a username is born, so there is nothing to pick from —
    // the names it already holds would only be duplicates. A new one is typed.
    expect(usernamesForPlatform(rows, 'tiktok')).toEqual([])
  })

  it('offers nothing until a platform is chosen', () => {
    expect(usernamesForPlatform(rows, '')).toEqual([])
    expect(usernamesForPlatform(rows, '   ')).toEqual([])
  })

  it('matches the platform regardless of letter case', () => {
    expect(usernamesForPlatform([account({ platform: 'TikTok', username: 'sliceoflivou' })], 'THREADS')).toEqual([
      'sliceoflivou',
    ])
  })
})

describe('samePlatform', () => {
  it('compares without regard to case', () => {
    expect(samePlatform('Tiktok', 'tiktok')).toBe(true)
    expect(samePlatform('tiktok', 'TIKTOK')).toBe(true)
  })

  it('separates different platforms', () => {
    expect(samePlatform('shopee', 'tiktok')).toBe(false)
  })
})
