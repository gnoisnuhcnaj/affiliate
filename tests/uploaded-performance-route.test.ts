import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { accounts, contents, unggahanMetrics, unggahans } from '@/db/schema'
import { createTestDb } from './helpers/test-db'

const state = vi.hoisted(() => ({ db: null as unknown, allowed: true, asked: [] as unknown[][] }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => state.db }))
vi.mock('@/lib/api-auth-middleware', () => ({
  requirePagePermission: async (...args: unknown[]) => {
    state.asked.push(args)
    return state.allowed ? { ok: true } : { ok: false, response: NextResponse.json({}, { status: 403 }) }
  },
}))

import { GET as GET_CHECKPOINTS } from '@/app/api/uploaded/performance/checkpoints/route'
import { GET } from '@/app/api/uploaded/performance/route'

const get = (query: string) => GET(new Request(`http://localhost/api/uploaded/performance${query}`))

beforeEach(async () => {
  const db = await createTestDb()
  Object.assign(state, { db, allowed: true, asked: [] })
  await db.insert(contents).values([{ id: 'c1', filename: 'a.jpg' }, { id: 'c2', filename: 'b.jpg' }])
  await db.insert(accounts).values({ id: 'a', platform: 'tiktok', username: 'livou' })
  const base = { socialAccountId: 'a', linkUpload: 'https://x', uploadedAt: '2026-12-20' }
  await db.insert(unggahans).values([
    { ...base, id: 'u1', contentId: 'c1', platform: 'tiktok', latestMetrics: { views: 10 }, latestDelta: { views: 2 }, latestMeasuredAt: '2026-12-21' },
    { ...base, id: 'u2', contentId: 'c1', platform: 'shopee' },
    { ...base, id: 'u3', contentId: 'c2', platform: 'tiktok', latestMetrics: { views: 99 } },
  ])
})

describe('GET /api/uploaded/performance', () => {
  it('returns only the measured publications of the requested Content', async () => {
    const response = await get('?contentId=c1')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      platforms: [{ platform: 'tiktok', metrics: { views: 10 }, delta: { views: 2 }, measuredAt: '2026-12-21' }],
    })
  })

  it('is gated on the Uploaded page, not on Content', async () => {
    state.allowed = false
    expect((await get('?contentId=c1')).status).toBe(403)
    expect(state.asked).toEqual([['/uploaded', 'view']])
  })

  it('requires a contentId', async () => {
    expect((await get('')).status).toBe(400)
  })
})

describe('GET /api/uploaded/performance/checkpoints', () => {
  it('returns the numbers per age, measured by a machine and never by a typed-in sales figure', async () => {
    const at = (days: number) => new Date(Date.now() - 10 * 86_400_000 + days * 86_400_000).toISOString()
    const db = state.db as Awaited<ReturnType<typeof createTestDb>>
    await db.insert(unggahans).values({
      id: 'recent', contentId: 'c2', platform: 'instagram', socialAccountId: 'a', linkUpload: 'https://x', uploadedAt: at(0),
    })
    await db.insert(unggahanMetrics).values([
      { id: 'm1', unggahanId: 'recent', metrics: { views: 50 }, source: 'agent', measuredAt: at(1) },
      { id: 'm2', unggahanId: 'recent', metrics: { views: 700 }, source: 'agent', measuredAt: at(6.5) },
      { id: 'm3', unggahanId: 'recent', metrics: { views: 50, sales: 2 }, source: 'manual', measuredAt: at(7) },
    ])
    const { posts } = (await (await GET_CHECKPOINTS()).json()) as { posts: { id: string; checkpoints: unknown }[] }
    expect(posts.find((post) => post.id === 'recent')?.checkpoints).toEqual({ 1: { views: 50 }, 7: { views: 700 } })
    state.allowed = false
    expect((await GET_CHECKPOINTS()).status).toBe(403)
  })
})
