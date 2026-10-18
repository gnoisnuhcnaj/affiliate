import { describe, expect, it } from 'vitest'
import { syncAccountConnections } from '@/lib/account-connection'

const row = { accountId: 'internal', integrationId: 'ch', providerId: 'buffer', platform: 'facebook', username: 'Not a Page username', nativeAccountId: 'page-native', identityConfirmed: true }
const channel = { id: 'ch', platform: 'facebook', name: 'Page Name', profile: null, nativeAccountId: 'page-native', externalLink: 'https://facebook.com/page', disconnected: false, locked: false }

describe('confirmed Buffer Page identity', () => {
  it('verifies native Page identity instead of pretending display names are usernames', async () => {
    const result = await syncAccountConnections([row], { clientsByProvider: { buffer: { listAccounts: async () => [channel] } }, checkedAt: 'now' })
    expect(result[0]?.status).toBe('connected')
  })
  it('refuses a changed native Page identity and disconnected channels', async () => {
    const mismatch = await syncAccountConnections([row], { clientsByProvider: { buffer: { listAccounts: async () => [{ ...channel, nativeAccountId: 'different' }] } }, checkedAt: 'now' })
    expect(mismatch[0]?.status).toBe('mismatch')
    const broken = await syncAccountConnections([row], { clientsByProvider: { buffer: { listAccounts: async () => [{ ...channel, disconnected: true }] } }, checkedAt: 'now' })
    expect(broken[0]?.status).toBe('broken')
  })
})
