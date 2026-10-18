import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { accounts, autoScheduleQueue, autoScheduleStages, contents, appSettings, bufferConnections } from '@/db/schema'
import { encryptSecret } from '@/lib/crypto'
import { ensureLegacyBufferConnection, listBufferConnections, resolveBufferConnection, saveBufferConnectionEntry } from '@/lib/buffer-connections'

describe('Buffer connection isolation', () => {
  it('reconciles only the pinned connection even when channel and post ids overlap', async () => {
    const db = await createTestDb()
    await db.insert(bufferConnections).values([{ id: 'a', organizationId: 'org-a', organizationName: 'Same', ownerAccountId: 'owner-a', credentialEncrypted: 'synthetic' }, { id: 'b', organizationId: 'org-b', organizationName: 'Same', ownerAccountId: 'owner-b', credentialEncrypted: 'synthetic' }])
    await db.insert(accounts).values({ id: 'account', platform: 'threads', username: 'handle' })
    for (const id of ['a', 'b']) {
      await db.insert(contents).values({ id, filename: `${id}.jpg` })
      await db.insert(autoScheduleQueue).values({ id, contentId: id, accountId: 'account', platform: 'threads', scheduledFor: '2026-10-12', caption: 'Caption', productIds: '[]' })
      await db.insert(autoScheduleStages).values({ id, queueId: id, kind: 'main', status: 'progress', providerId: 'buffer', bufferConnectionId: id, providerAccountId: 'same-channel', externalId: 'same-post', providerOrganizationId: `org-${id}` })
    }
    const read = vi.fn(async () => ({ status: 'queued' as const, releaseUrl: null, publishedAt: null }))
    const { reconcileInFlight } = await import('@/lib/publication-reconcile')
    const outcomes = await reconcileInFlight(db, { submitMain: async () => { throw new Error('no publish') }, fetchState: read }, 'buffer', 'org-a', 'a')
    expect(outcomes.map((outcome) => outcome.queueId)).toEqual(['a'])
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('stores separate organizations with identical labels and refuses cross-owner rotation', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'test-secret')
    try {
      const db = await createTestDb()
      const fake = (owner: string, organizationId: string) => (async (_url: string, init: RequestInit) => {
        const body: { query: string } = JSON.parse(String(init.body))
        return Response.json({ data: body.query.includes('Connection') ? { account: { id: owner, organizations: [{ id: organizationId, name: 'My Organization' }] } } : { channels: [] } })
      }) as typeof fetch
      const a = await saveBufferConnectionEntry(db, { apiKey: 'key-a', organizationId: 'org-a' }, fake('owner-a', 'org-a'))
      const b = await saveBufferConnectionEntry(db, { apiKey: 'key-b', organizationId: 'org-b' }, fake('owner-b', 'org-b'))
      expect(a.id).not.toBe(b.id)
      expect(await listBufferConnections(db)).toHaveLength(2)
      expect((await resolveBufferConnection(db, a.id))?.secret).toBe('key-a')
      expect((await resolveBufferConnection(db, b.id))?.secret).toBe('key-b')
      await expect(saveBufferConnectionEntry(db, { id: a.id, expectedRevision: 1, apiKey: 'wrong', organizationId: 'org-a' }, fake('owner-b', 'org-a'))).rejects.toThrow(/pemilik/)
      await expect(saveBufferConnectionEntry(db, { apiKey: 'duplicate', organizationId: 'org-a' }, fake('owner-a', 'org-a'))).rejects.toThrow()
      const { eq } = await import('drizzle-orm')
      await db.update(bufferConnections).set({ archivedAt: '2026-10-12T00:00:00Z' }).where(eq(bufferConnections.id, a.id))
      expect(await resolveBufferConnection(db, a.id)).toBeNull()
      expect((await resolveBufferConnection(db, a.id, true))?.secret).toBe('key-a')
    } finally { vi.unstubAllEnvs() }
  })
  it('materializes the legacy encrypted key idempotently without returning secrets', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'test-secret')
    try {
      const db = await createTestDb()
      await db.insert(appSettings).values([
        { key: 'engine_api_key:buffer', value: encryptSecret('synthetic-key') },
        { key: 'engine_scope:buffer', value: JSON.stringify({ accountId: 'owner', organizationId: 'org', name: 'Organization', revision: 2 }) },
      ])
      await ensureLegacyBufferConnection(db)
      await ensureLegacyBufferConnection(db)
      const rows = await listBufferConnections(db)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ id: 'buffer-legacy', organizationName: 'Organization', revision: 2 })
      expect(JSON.stringify(rows)).not.toContain('synthetic-key')
      expect(JSON.stringify(rows)).not.toContain('credentialEncrypted')
      expect((await resolveBufferConnection(db, 'buffer-legacy'))?.secret).toBe('synthetic-key')
      expect(await resolveBufferConnection(db, 'unknown')).toBeNull()
    } finally { vi.unstubAllEnvs() }
  })
})
