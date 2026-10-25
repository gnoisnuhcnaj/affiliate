import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DbConnection } from '@/db'
import { discussionPost } from '@/lib/creator-space-discussion-route'
const post = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 'message' }))
vi.mock('@/lib/creator-space-discussion', () => ({ postDiscussionMessage: post, listDiscussionMessages: vi.fn() }))
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
const db = {} as DbConnection
const request = (origin?: string) => new Request('http://0.0.0.0:3000/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify({ body: 'Synthetic message', revisionId: 'revision', requestId: 'request' }) })
describe('Creator Space discussion canonical origin', () => {
  it('accepts public browser Origin for both author realms behind the internal proxy', async () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    for (const kind of ['staff', 'freelancer'] as const) {
      const response = await discussionPost(request('https://affiliate.example.test'), db, 'submission', { kind, id: 'author', name: 'Author' })
      expect(response.status, await response.clone().text()).toBe(201)
    }
    expect(post).toHaveBeenCalledTimes(2)
  })
  it('continues rejecting foreign, null and missing origins before message writes', async () => {
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    for (const origin of [undefined, 'null', 'https://evil.example.test', 'http://0.0.0.0:3000']) expect((await discussionPost(request(origin), db, 'submission', { kind: 'staff', id: 'author', name: 'Author' })).status).toBe(403)
    expect(post).not.toHaveBeenCalled()
  })
})
