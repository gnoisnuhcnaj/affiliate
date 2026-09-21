import { describe, expect, it } from 'vitest'
import { samePlatform, toAccountOptions, type RegistryAccountRef } from '@/lib/account-options'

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

describe('samePlatform', () => {
  it('compares without regard to case', () => {
    expect(samePlatform('Tiktok', 'tiktok')).toBe(true)
    expect(samePlatform('tiktok', 'TIKTOK')).toBe(true)
  })

  it('separates different platforms', () => {
    expect(samePlatform('shopee', 'tiktok')).toBe(false)
  })
})
