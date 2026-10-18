import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { getEngineScope, getStoredEngineCredential } from '@/lib/automate-tools/credentials'
import { accounts, contents, autoScheduleQueue, autoScheduleStages } from '@/db/schema'
import { saveBufferConnection, inspectBufferConnection } from '@/lib/buffer-connection'

const fake = (organizations = [{ id: 'org', name: 'Team' }]) => (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as { query: string }
  return Response.json({ data: body.query.includes('channels(') ? { channels: [] } : { account: { id: 'owner', organizations } } })
}) as typeof fetch

afterEach(() => vi.unstubAllEnvs())
describe('Buffer connection validation and encrypted persistence', () => {
  it('inspects without storing and requires explicit accessible organization on save', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'test-encryption-secret')
    const db = await createTestDb()
    const result = await inspectBufferConnection(db, 'dummy', fake())
    expect(result.organizations).toHaveLength(1)
    expect(await getStoredEngineCredential(db, 'buffer')).toBeNull()
    await expect(saveBufferConnection(db, { apiKey: 'dummy', organizationId: 'wrong', expectedRevision: 0 }, fake())).rejects.toThrow(/organisasi/i)
    expect(await getStoredEngineCredential(db, 'buffer')).toBeNull()
    await saveBufferConnection(db, { apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }, fake())
    expect((await getEngineScope(db, 'buffer'))?.organizationId).toBe('org')
    expect((await getStoredEngineCredential(db, 'buffer'))?.value).not.toContain('dummy')
  })
  it('blocks organization changes while a Buffer outcome is uncertain but permits same-organization rotation', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'test-encryption-secret')
    const db = await createTestDb()
    await saveBufferConnection(db, { apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }, fake())
    await db.insert(contents).values({ id: 'c', filename: 'c.jpg' })
    await db.insert(accounts).values({ id: 'a', username: 'handle', platform: 'threads' })
    await db.insert(autoScheduleQueue).values({ id: 'q', contentId: 'c', accountId: 'a', platform: 'threads', caption: 'Caption', productIds: '[]', scheduledFor: '2026-10-11' })
    await db.insert(autoScheduleStages).values({ id: 's', queueId: 'q', kind: 'main', providerId: 'buffer', providerOrganizationId: 'org', status: 'unknown' })
    await expect(saveBufferConnection(db, { apiKey: 'new', organizationId: 'other', expectedRevision: 1 }, fake([{ id: 'other', name: 'Other' }]))).rejects.toThrow(/masih berjalan/i)
    await saveBufferConnection(db, { apiKey: 'new', organizationId: 'org', expectedRevision: 1 }, fake())
    expect((await getEngineScope(db, 'buffer'))?.revision).toBe(2)
  })

  it('rejects stale saves without replacing the old credential', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'test-encryption-secret')
    const db = await createTestDb()
    await saveBufferConnection(db, { apiKey: 'dummy', organizationId: 'org', expectedRevision: 0 }, fake())
    const before = await getStoredEngineCredential(db, 'buffer')
    await expect(saveBufferConnection(db, { apiKey: 'replacement', organizationId: 'org', expectedRevision: 0 }, fake())).rejects.toThrow(/berubah/i)
    expect(await getStoredEngineCredential(db, 'buffer')).toEqual(before)
  })
})
