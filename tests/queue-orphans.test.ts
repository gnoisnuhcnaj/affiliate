import { describe, expect, it } from 'vitest'
import { findOrphanQueueRows, type QueueAccountRef, type StoredQueueRow } from '@/lib/auto-schedule'

/**
 * Which stored queue rows have no live Akun left behind them.
 *
 * `buildQueue` refuses to CREATE a row for an archived Akun, but it only ever
 * inserts — so a row born before its Akun was archived stays in the queue for
 * good, naming an identity the registry no longer shows. These tests pin the
 * other half of that rule, including the two cases that must NOT be removed.
 */

const row = (partial: Partial<StoredQueueRow> = {}): StoredQueueRow => ({
  id: partial.id ?? 'r1',
  accountId: partial.accountId ?? 'a1',
  platform: partial.platform ?? 'threads',
  status: partial.status ?? 'pending',
})

const account = (id: string, archived = false): QueueAccountRef => ({ id, archived })

describe('findOrphanQueueRows', () => {
  it('keeps a row whose Akun is live', () => {
    expect(findOrphanQueueRows([row()], [account('a1')])).toEqual([])
  })

  it('removes a row whose Akun is archived', () => {
    // The real case: the account was retired after the row was built.
    const orphans = findOrphanQueueRows([row()], [account('a1', true)])

    expect(orphans).toHaveLength(1)
    expect(orphans[0]?.id).toBe('r1')
  })

  it('KEEPS a completed row whose Akun is archived', () => {
    // History, and the only record of which steps were done. An Unggahan proves
    // the main post went out but says nothing about the self-comment, so
    // deleting this row would erase whether the comment was ever made — and
    // Threads/Facebook may only read `Completed` once BOTH steps are done.
    expect(findOrphanQueueRows([row({ status: 'completed' })], [account('a1', true)])).toEqual([])
  })

  it('removes a row whose Akun is missing from the registry', () => {
    // No identity to post through is the same practical outcome as archived.
    expect(findOrphanQueueRows([row()], [])).toHaveLength(1)
  })

  it('keeps an IN-FLIGHT row even when its Akun was archived mid-flight', () => {
    // The engine may be holding a real post. Deleting the row would destroy the
    // only record of it, and there would be nothing left to reconcile against.
    expect(findOrphanQueueRows([row({ status: 'progress' })], [account('a1', true)])).toEqual([])
  })

  it('removes a row on a platform the queue no longer targets', () => {
    // A live Akun, but nothing will ever advance this row.
    expect(findOrphanQueueRows([row({ platform: 'twitter' })], [account('a1')])).toHaveLength(1)
  })

  it('keeps a live row on a platform the queue still targets', () => {
    for (const platform of ['threads', 'facebook', 'instagram', 'shopee', 'tiktok']) {
      expect(findOrphanQueueRows([row({ platform })], [account('a1')])).toEqual([])
    }
  })

  it('judges each row by its OWN Akun', () => {
    // Two rows on one Content: only the one on the retired Akun goes.
    const rows = [
      row({ id: 'keep', accountId: 'live' }),
      row({ id: 'drop', accountId: 'retired' }),
    ]
    const orphans = findOrphanQueueRows(rows, [account('live'), account('retired', true)])

    expect(orphans.map((r) => r.id)).toEqual(['drop'])
  })

  it('returns nothing for an empty queue', () => {
    expect(findOrphanQueueRows([], [account('a1')])).toEqual([])
  })
})
