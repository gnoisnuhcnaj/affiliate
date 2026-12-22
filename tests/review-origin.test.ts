import { afterEach, describe, expect, it, vi } from 'vitest'
import { PATCH } from '@/app/api/freelance-review/[id]/route'
const review = vi.hoisted(() => vi.fn().mockResolvedValue({ storedSnapshotKey: null }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => ({}) }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: async () => ({ ok: true, member: { id: 'staff', name: 'Staff' } }) }))
vi.mock('@/lib/session-config', () => ({ sessionSecret: () => 'synthetic-secret' }))
vi.mock('@/lib/creator-space-submissions', () => ({ reviewSubmission: review, submissionHistory: vi.fn() }))
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
describe('review canonical origin', () => {
  it('accepts configured public origin and rejects foreign and oversized requests', async () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    const body = { decision: 'approved', reason: '', expectedRevision: 1, requestId: 'review-request' }
    const request = (origin: string, data: unknown = body) => new Request('http://internal:3000/api/review', { method: 'PATCH', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const context = { params: Promise.resolve({ id: 'submission' }) }
    expect((await PATCH(request('https://affiliate.example.test'), context)).status).toBe(200)
    expect((await PATCH(request('https://evil.example.test'), context)).status).toBe(403)
    expect((await PATCH(request('https://affiliate.example.test', { ...body, reason: 'x'.repeat(9000) }), context)).status).toBe(400)
    expect(review).toHaveBeenCalledTimes(1)
  })
})
