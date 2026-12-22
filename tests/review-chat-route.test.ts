import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { PATCH } from '@/app/api/freelance-review/[id]/route'
const mocks = vi.hoisted(() => ({ role: vi.fn(), secret: vi.fn(), db: vi.fn(), review: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.role }))
vi.mock('@/lib/session-config', () => ({ sessionSecret: mocks.secret }))
vi.mock('@/db', () => ({ getDbOrThrow: mocks.db }))
vi.mock('@/lib/creator-space-submissions', () => ({ reviewSubmission: mocks.review, submissionHistory: vi.fn() }))
const params = { params: Promise.resolve({ id: 'submission' }) }
const input = { decision: 'approved', reason: '', expectedRevision: 1, requestId: 'review-request-001' }
const request = (body: unknown, origin = 'http://localhost') => new Request('http://localhost/api/freelance-review/submission', { method: 'PATCH', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
beforeEach(() => { vi.clearAllMocks(); mocks.role.mockResolvedValue({ ok: true, member: { id: 'staff', name: 'Reviewer' } }); mocks.secret.mockReturnValue('configured'); mocks.db.mockResolvedValue({}); mocks.review.mockResolvedValue({ storedSnapshotKey: null }) })
describe('review chat route', () => {
  it('rejects denied callers, missing secret, other origin and forged author fields', async () => {
    mocks.role.mockResolvedValueOnce({ ok: false, response: NextResponse.json({ error: 'denied' }, { status: 403 }) })
    expect((await PATCH(request(input), params)).status).toBe(403)
    mocks.secret.mockReturnValueOnce(null)
    expect((await PATCH(request(input), params)).status).toBe(403)
    expect((await PATCH(request(input, 'https://other.test'), params)).status).toBe(403)
    expect((await PATCH(request({ ...input, reviewerId: 'spoof' }), params)).status).toBe(400)
    expect((await PATCH(request({ ...input, requestId: undefined }), params)).status).toBe(400)
    expect(mocks.review).not.toHaveBeenCalled()
  })
  it('passes only server identity and request id to the atomic service', async () => {
    expect((await PATCH(request(input), params)).status).toBe(200)
    expect(mocks.review).toHaveBeenCalledWith({}, 'submission', { ...input, reviewerId: 'staff', reviewerName: 'Reviewer', attachment: null, snapshotKey: null })
  })
})
