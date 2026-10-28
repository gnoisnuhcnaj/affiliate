import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { PATCH } from '@/app/api/products/[id]/route'

const mocks = vi.hoisted(() => ({ gate: vi.fn(), db: vi.fn(), deletePhoto: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/r2', () => ({ deletePhoto: mocks.deletePhoto }))

function database() {
  const where = vi.fn()
    .mockResolvedValueOnce([{ id: 'product', photoFilename: 'cover.jpg' }])
    .mockResolvedValueOnce([{ filename: 'extra.jpg' }])
    .mockResolvedValueOnce([{ id: 'product', photoFilename: 'extra.jpg' }])
  const updateWhere = vi.fn().mockResolvedValue(undefined)
  const set = vi.fn(() => ({ where: updateWhere }))
  const deleteWhere = vi.fn().mockResolvedValue(undefined)
  const values = vi.fn().mockResolvedValue(undefined)
  const tx = { update: vi.fn(() => ({ set })), delete: vi.fn(() => ({ where: deleteWhere })), insert: vi.fn(() => ({ values })) }
  const transaction = vi.fn(async (callback: (value: typeof tx) => Promise<void>) => callback(tx))
  mocks.db.mockResolvedValue({ select: () => ({ from: () => ({ where }) }), transaction })
  return { transaction, set, values, updateWhere }
}

function patch(body: unknown) {
  return PATCH(new Request('http://localhost/api/products/product', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: 'product' }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.gate.mockResolvedValue({ ok: true })
  mocks.deletePhoto.mockResolvedValue(undefined)
})

describe('product media edit', () => {
  it('promotes the retained extra to cover and deletes only the removed object after commit', async () => {
    const db = database()
    const response = await patch({ photoOrder: ['extra.jpg'], removedPhotos: ['cover.jpg'] })
    expect(response.status).toBe(200)
    expect(db.set).toHaveBeenCalledWith({ photoFilename: 'extra.jpg' })
    expect(db.values).not.toHaveBeenCalled()
    expect(mocks.deletePhoto).toHaveBeenCalledExactlyOnceWith('cover.jpg')
    expect(db.updateWhere.mock.invocationCallOrder[0]).toBeLessThan(mocks.deletePhoto.mock.invocationCallOrder[0])
    expect(mocks.gate).toHaveBeenCalledWith('/brand-product', 'edit')
  })

  it.each([
    { photoOrder: [], removedPhotos: ['cover.jpg', 'extra.jpg'] },
    { photoOrder: ['extra.jpg'], removedPhotos: ['foreign.jpg'] },
    { photoOrder: ['extra.jpg'], removedPhotos: ['extra.jpg'] },
    { photoOrder: ['extra.jpg'] },
    { photoOrder: ['cover.jpg', 'extra.jpg'], removedPhotos: 'cover.jpg' },
    { removedPhotos: ['cover.jpg'] },
  ])('rejects empty covers, foreign keys, duplicates, and incomplete ownership sets: %j', async (body) => {
    const db = database()
    expect((await patch(body)).status).toBe(400)
    expect(db.transaction).not.toHaveBeenCalled()
    expect(mocks.deletePhoto).not.toHaveBeenCalled()
  })

  it('does not delete storage when the database commit fails', async () => {
    const db = database()
    db.transaction.mockRejectedValueOnce(new Error('transaction failed'))
    expect((await patch({ photoOrder: ['extra.jpg'], removedPhotos: ['cover.jpg'] })).status).toBe(500)
    expect(mocks.deletePhoto).not.toHaveBeenCalled()
  })

  it('keeps reorder-only requests compatible without deleting objects', async () => {
    database()
    expect((await patch({ photoOrder: ['extra.jpg', 'cover.jpg'] })).status).toBe(200)
    expect(mocks.deletePhoto).not.toHaveBeenCalled()
  })

  it('rejects unauthorized edits before accessing storage or the database', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) })
    expect((await patch({ photoOrder: ['extra.jpg'], removedPhotos: ['cover.jpg'] })).status).toBe(403)
    expect(mocks.db).not.toHaveBeenCalled()
    expect(mocks.deletePhoto).not.toHaveBeenCalled()
  })
})
