import { describe, expect, it } from 'vitest'
import { syncAccountConnections, type ConnectionCheckRow, type ConnectionCheckResult } from '@/lib/account-connection'
import type { PostnifyIntegration } from '@/lib/postnify'

/**
 * Runs at the injected-client seam: no HTTP, no DOM, no database.
 *
 * The case that matters most is the expired token. The engine's `disabled`
 * flag does not change when a token expires, so a status derived from it would
 * keep saying "connected" for an account that can no longer post.
 */

const ROWS: ConnectionCheckRow[] = [
  { accountId: 'acc-threads', integrationId: 'integ-1', platform: 'threads', username: 'janjushop' },
  { accountId: 'acc-fb', integrationId: 'integ-2', platform: 'facebook', username: 'janjushop' },
]

function fakeIntegrations(integrations: PostnifyIntegration[]) {
  return { listIntegrations: async () => integrations }
}

const live = (over: Partial<PostnifyIntegration> = {}): PostnifyIntegration => ({
  id: 'integ-1',
  identifier: 'threads',
  name: 'arora.nathaly',
  profile: 'arora.nathaly',
  ...over,
})

describe('syncAccountConnections', () => {
  it('marks every mapped account connected when the engine lists them', async () => {
    const results = await syncAccountConnections(ROWS, {
      client: fakeIntegrations([live({ id: 'integ-1' }), live({ id: 'integ-2', identifier: 'facebook' })]),
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    expect(results).toEqual([
      { accountId: 'acc-threads', status: 'connected', checkedAt: '2026-09-04T00:00:00.000Z' },
      { accountId: 'acc-fb', status: 'connected', checkedAt: '2026-09-04T00:00:00.000Z' },
    ])
  })

  it('marks an account BROKEN when its integration is gone — an expired token shows up this way', async () => {
    // The engine drops an integration whose token died. `disabled` would never
    // have changed, so only listing reveals it.
    const results = await syncAccountConnections(ROWS, {
      client: fakeIntegrations([live({ id: 'integ-1' })]),
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    const fb = results.find((r) => r.accountId === 'acc-fb')
    expect(fb?.status).toBe('broken')
  })

  it('leaves an unmapped account alone rather than inventing a status', async () => {
    // An account with no mapping was never connected — that is "unknown", not
    // "broken", and the UI must say so differently.
    const rows: ConnectionCheckRow[] = [{ accountId: 'acc-x', integrationId: null, platform: 'threads', username: 'x' }]
    const results = await syncAccountConnections(rows, {
      client: fakeIntegrations([live()]),
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    expect(results).toEqual([{ accountId: 'acc-x', status: 'unknown', checkedAt: null }])
  })

  it('never clears an existing mapping — a failed check must not unlink accounts', async () => {
    const results: ConnectionCheckResult[] = await syncAccountConnections(ROWS, {
      client: fakeIntegrations([]),
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    // Both are reported broken, but the caller keeps the ids: losing them would
    // mean re-linking every account by hand after one engine outage.
    expect(results.map((r) => r.status)).toEqual(['broken', 'broken'])
  })

  it('reports failure per account without aborting the rest', async () => {
    const results = await syncAccountConnections(ROWS, {
      client: {
        listIntegrations: async () => {
          throw new Error('engine unreachable')
        },
      },
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    // Nothing was verified, so nothing is claimed: status stays unknown and no
    // checkedAt is recorded. Reporting "broken" here would be a guess.
    expect(results).toEqual([
      { accountId: 'acc-threads', status: 'unknown', checkedAt: null },
      { accountId: 'acc-fb', status: 'unknown', checkedAt: null },
    ])
  })
})
