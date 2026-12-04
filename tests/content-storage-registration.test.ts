import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { creators, products, teamMembers, contents, stagedMediaUploads } from '@/db/schema'
import { POST } from '@/app/api/contents/route'
const mocks = vi.hoisted(() => ({ db: vi.fn(), copy: vi.fn<(source: string, target: string) => Promise<void>>(async () => {}), upload: vi.fn<(key: string, bytes: Uint8Array, mime: string) => Promise<void>>(async () => {}) }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: async () => ({ ok: true, member: { id: 'staff' } }) }))
vi.mock('@/lib/r2', () => ({ r2Configured: () => true, uploadPhoto: mocks.upload, copyMediaObject: mocks.copy, mediaObjectIdentity: async (key: string) => key.startsWith('staging/') || mocks.copy.mock.calls.some((call) => call[1] === key) ? { etag: 'synthetic', size: 100, contentType: key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } : null, photoPublicUrl: (key: string) => `https://media.example.test/${key}` }))
vi.mock('@/lib/api-auto-schedule', () => ({ buildQueueForContent: async () => {} }))
beforeEach(() => vi.clearAllMocks())

describe('Content folder registration', () => {
  it('promotes mixed media to one coded folder and returns the same result on retry', async () => {
    const db = await createTestDb(); mocks.db.mockResolvedValue(db)
    await db.insert(creators).values({ id: 'creator', name: 'Creator', nameKey: 'creator', employmentStatus: 'inhouse', dateJoin: '2026-10-22' })
    await db.insert(teamMembers).values({ id: 'staff', name: 'Staff', type: 'human', status: 'active', creatorId: 'creator' })
    await db.insert(products).values({ id: 'product', brand: 'Brand', name: 'Product', photoFilename: 'legacy.jpg', shopeeLink: 'https://shopee.co.id/product', picName: 'Staff' })
    await db.insert(stagedMediaUploads).values({ key: 'staging/video/file.mp4', ownerId: 'staff', status: 'ready', metadata: { kind: 'video', mime: 'video/mp4', size: 100 } })
    const makeRequest = () => {
      const form = new FormData()
      for (const [key, value] of Object.entries({ operationId: 'operation-mixed', jenis: 'carousel', mediaKinds: 'photo,video', pic: 'staff', creatorId: 'creator', creationMethod: 'self_shoot', tagIds: '[]', productIds: 'product', videoKeys: 'staging/video/file.mp4' })) form.append(key, value)
      form.append('contents', new File([new Uint8Array([1,2,3])], 'photo.jpg', { type: 'image/jpeg' }))
      return new Request('http://localhost/api/contents', { method: 'POST', body: form })
    }
    const response = await POST(makeRequest())
    expect(response.status, await response.clone().text()).toBe(201)
    const [saved] = await db.select().from(contents)
    expect(saved.filename).toMatch(new RegExp(`^contents/${saved.contentCode}/${saved.contentCode}_01_`))
    expect(mocks.copy).toHaveBeenCalledTimes(2)
    expect(mocks.copy.mock.calls[1]?.[1]).toMatch(new RegExp(`^contents/${saved.contentCode}/${saved.contentCode}_02_`))
    const retry = await POST(makeRequest())
    expect(retry.status).toBe(200)
    expect(await db.select().from(contents)).toHaveLength(1)
    expect(mocks.upload).toHaveBeenCalledTimes(1)
    expect(mocks.copy).toHaveBeenCalledTimes(2)
  })
})
