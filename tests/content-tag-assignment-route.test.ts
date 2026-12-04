import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { contents } from '@/db/schema'
import { createTag, listContentTagDetails } from '@/lib/api-tags'
import { PATCH } from '@/app/api/contents/[id]/route'
const mocks = vi.hoisted(() => ({ db: vi.fn(), gate: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
beforeEach(() => { mocks.gate.mockResolvedValue({ ok: true }) })
const request = (body: unknown) => new Request('http://localhost/api/contents/c', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const params = { params: Promise.resolve({ id: 'c' }) }
describe('Content registered tag write boundary', () => {
  it('rejects free labels and unknown IDs; supports assignment, omission and clear', async () => {
    const db = await createTestDb()
    mocks.db.mockResolvedValue(db)
    await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
    const tag = await createTag(db, { name: 'Registered', color: 'info' })
    expect((await PATCH(request({ tags: ['Forged'] }), params)).status).toBe(400)
    expect((await PATCH(request({ tagIds: ['missing'] }), params)).status).toBe(400)
    expect((await PATCH(request({ tagIds: [tag.id] }), params)).status).toBe(200)
    expect((await listContentTagDetails(db)).get('c')?.[0].id).toBe(tag.id)
    expect((await PATCH(request({ creationMethod: 'self_shoot' }), params)).status).toBe(200)
    expect((await listContentTagDetails(db)).get('c')?.[0].id).toBe(tag.id)
    expect((await PATCH(request({ tagIds: [] }), params)).status).toBe(200)
    expect((await listContentTagDetails(db)).get('c')).toBeUndefined()
    expect((await db.select().from(contents).where(eq(contents.id, 'c')))[0].filename).toBe('image.jpg')
    // Missing primary product must roll back the metadata in the same PATCH.
    expect((await PATCH(request({ productName: 'Changed', brand: 'Brand', creationMethod: 'ai_generate' }), params)).status).toBe(500)
    expect((await db.select().from(contents).where(eq(contents.id, 'c')))[0].creationMethod).toBe('self_shoot')
  })
})
