import { describe, expect, it } from 'vitest'
import { syncAccountConnections, type ConnectionCheckRow, type ConnectionCheckResult } from '@/lib/account-connection'
import type { AutomateToolAccount } from '@/lib/automate-tools/types'

/**
 * Runs at the injected-client seam: no HTTP, no DOM, no database.
 *
 * The case that matters most is the expired token. The engine's `disabled`
 * flag does not change when a token expires, so a status derived from it would
 * keep saying "connected" for an account that can no longer post.
 */

const ROWS: ConnectionCheckRow[] = [
  { accountId: 'acc-threads', integrationId: 'integ-1', providerId: 'postnify', platform: 'threads', username: 'janjushop' },
  { accountId: 'acc-fb', integrationId: 'integ-2', providerId: 'postnify', platform: 'facebook', username: 'janjushop' },
]

function fakeIntegrations(integrations: AutomateToolAccount[]) {
  return { listAccounts: async () => integrations }
}

const live = (over: Partial<AutomateToolAccount> = {}): AutomateToolAccount => ({
  id: 'integ-1',
  platform: 'threads',
  name: 'arora.nathaly',
  profile: 'arora.nathaly',
  ...over,
})

describe('syncAccountConnections', () => {
  it('marks every mapped account connected when the engine lists them', async () => {
    const results = await syncAccountConnections(ROWS, {
      clientsByProvider: {
        postnify: fakeIntegrations([live({ id: 'integ-1' }), live({ id: 'integ-2', platform: 'facebook' })]),
      },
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
      clientsByProvider: { postnify: fakeIntegrations([live({ id: 'integ-1' })]) },
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    const fb = results.find((r) => r.accountId === 'acc-fb')
    expect(fb?.status).toBe('broken')
  })

  it('leaves an unmapped account alone rather than inventing a status', async () => {
    // An account with no mapping was never connected — that is "unknown", not
    // "broken", and the UI must say so differently.
    const rows: ConnectionCheckRow[] = [
      { accountId: 'acc-x', integrationId: null, providerId: 'postnify', platform: 'threads', username: 'x' },
    ]
    const results = await syncAccountConnections(rows, {
      clientsByProvider: { postnify: fakeIntegrations([live()]) },
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    expect(results).toEqual([{ accountId: 'acc-x', status: 'unknown', checkedAt: null }])
  })

  it('never clears an existing mapping — a failed check must not unlink accounts', async () => {
    const results: ConnectionCheckResult[] = await syncAccountConnections(ROWS, {
      clientsByProvider: { postnify: fakeIntegrations([]) },
      checkedAt: '2026-09-04T00:00:00.000Z',
    })
    // Both are reported broken, but the caller keeps the ids: losing them would
    // mean re-linking every account by hand after one engine outage.
    expect(results.map((r) => r.status)).toEqual(['broken', 'broken'])
  })

  it('reports failure per account without aborting the rest', async () => {
    const results = await syncAccountConnections(ROWS, {
      clientsByProvider: {
        postnify: {
          listAccounts: async () => {
            throw new Error('engine unreachable')
          },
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

/**
 * Two engines from here on (ADR-0035). An integration id only means something
 * to the machine that issued it, so these are the cases a single shared client
 * gets silently wrong — each one reports a working connection as dead.
 */
describe('syncAccountConnections — more than one engine', () => {
  const MIXED: ConnectionCheckRow[] = [
    { accountId: 'acc-pn', integrationId: 'pn-1', providerId: 'postnify', platform: 'threads', username: 'a' },
    { accountId: 'acc-other', integrationId: 'other-1', providerId: 'buffer', platform: 'threads', username: 'b' },
  ]

  it('checks each row against the engine that issued its id', async () => {
    // Both engines list their own id and neither knows the other's. One shared
    // client would report every row broken, which reads as "all our connections
    // died" and sends an operator re-linking everything by hand.
    const results = await syncAccountConnections(MIXED, {
      clientsByProvider: {
        postnify: fakeIntegrations([live({ id: 'pn-1' })]),
        buffer: fakeIntegrations([live({ id: 'other-1' })]),
      },
      checkedAt: '2026-10-03T00:00:00.000Z',
    })
    expect(results.map((r) => [r.accountId, r.status])).toEqual([
      ['acc-pn', 'connected'],
      ['acc-other', 'connected'],
    ])
  })

  it('reports one engine being unreachable without condemning the other', async () => {
    // An outage at one engine says nothing about accounts held by another.
    const results = await syncAccountConnections(MIXED, {
      clientsByProvider: {
        postnify: {
          listAccounts: async () => {
            throw new Error('engine unreachable')
          },
        },
        buffer: fakeIntegrations([live({ id: 'other-1' })]),
      },
      checkedAt: '2026-10-03T00:00:00.000Z',
    })
    expect(results.find((r) => r.accountId === 'acc-pn')?.status).toBe('unknown')
    expect(results.find((r) => r.accountId === 'acc-other')?.status).toBe('connected')
  })

  it('does not ask an engine about accounts it does not hold', async () => {
    // A wasted round trip can still fail for no reason, and that failure would
    // blank out statuses for an engine that was never asked anything.
    let asked = 0
    const results = await syncAccountConnections(
      [{ accountId: 'acc-pn', integrationId: 'pn-1', providerId: 'postnify', platform: 'threads', username: 'a' }],
      {
        clientsByProvider: {
          postnify: {
            listAccounts: async (): Promise<AutomateToolAccount[]> => {
              asked += 1
              return [live({ id: 'pn-1' })]
            },
          },
          buffer: {
            listAccounts: async (): Promise<AutomateToolAccount[]> => {
              asked += 1
              return []
            },
          },
        },
        checkedAt: '2026-10-03T00:00:00.000Z',
      },
    )
    expect(asked).toBe(1)
    expect(results[0]?.status).toBe('connected')
  })

  it('leaves a row alone when its provider has no client configured', async () => {
    // "We could not check" and "the connection is gone" are different facts,
    // and only one of them is something a person should act on.
    const results = await syncAccountConnections(
      [{ accountId: 'acc-other', integrationId: 'other-1', providerId: 'buffer', platform: 'threads', username: 'b' }],
      { clientsByProvider: {}, checkedAt: '2026-10-03T00:00:00.000Z' },
    )
    expect(results).toEqual([{ accountId: 'acc-other', status: 'unknown', checkedAt: null }])
  })
})
