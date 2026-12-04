import { describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { contents, teamMembers } from '@/db/schema'
import { createCreator } from '@/lib/api-creators'
import { listLibraryItems } from '@/lib/api-library'
import { PATCH } from '@/app/api/contents/[id]/route'
const mocks = vi.hoisted(() => ({ db: vi.fn(), gate: vi.fn() }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
const request = (body: unknown) => new Request('http://localhost/api/contents/c', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const params = { params: Promise.resolve({ id: 'c' }) }
describe('Content Creator assignment boundary', () => {
  it('accepts Creator-only updates, rejects clear/unknown, preserves omitted legacy and reports live name', async () => {
    const db = await createTestDb(); mocks.db.mockResolvedValue(db); mocks.gate.mockResolvedValue({ ok: true })
    await db.insert(contents).values({ id: 'c', filename: 'image.jpg' })
    expect((await listLibraryItems(db))[0].creatorId).toBeNull()
    const creator = await createCreator(db, { name: 'Creator', employmentStatus: 'freelance', dateJoin: '2026-10-15' })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Creator', type: 'human', creatorId: creator.id })
    expect((await PATCH(request({ creatorId: creator.id }), params)).status).toBe(200)
    expect((await listLibraryItems(db))[0]).toMatchObject({ creatorId: creator.id, creatorName: 'Creator' })
    expect((await PATCH(request({ creatorId: null }), params)).status).toBe(400)
    expect((await PATCH(request({ creatorId: 'unknown' }), params)).status).toBe(400)
    expect((await PATCH(request({ creationMethod: 'self_shoot' }), params)).status).toBe(200)
    expect((await listLibraryItems(db))[0].creatorId).toBe(creator.id)
  })
})
