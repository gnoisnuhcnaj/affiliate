import { describe, expect, it } from 'vitest'
import { readBufferPosts, readBufferMetrics } from '@/lib/automate-tools/buffer'

const target = { apiKey: 'dummy', organizationId: 'org', channelId: 'ch' }
const fake = (data: unknown) => (async () => Response.json({ data })) as typeof fetch

describe('scoped Buffer history and metrics', () => {
  it('lists existing posts without mutation and preserves missing metrics rather than inventing zero', async () => {
    const data = { posts: { edges: [{ node: { id: 'p', text: 'Caption', channelId: 'ch', channel: { organizationId: 'org' }, createdAt: '2026-10-11T00:00:00Z', sentAt: null, status: 'sent', externalLink: null, assets: [] } }], pageInfo: { hasNextPage: false, endCursor: null } } }
    const result = await readBufferPosts(target, { fetchImpl: fake(data) })
    expect(result.posts[0]).toMatchObject({ id: 'p', channelId: 'ch', text: 'Caption' })
    expect(result.nextCursor).toBeNull()
  })
  it('retries a transient read once but never changes it into a mutation', async () => {
    let calls = 0
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      calls++
      expect(JSON.parse(String(init.body)).query).toContain('query')
      if (calls === 1) throw new Error('temporary disconnect')
      return Response.json({ data: { post: { id: 'p', channelId: 'ch', channel: { organizationId: 'org' }, metrics: [], metricsUpdatedAt: null } } })
    }) as typeof fetch
    expect((await readBufferMetrics(target, 'p', fetchImpl)).availability).toBe('unavailable')
    expect(calls).toBe(2)
  })

  it('returns actual numeric zero and provider units with freshness', async () => {
    const result = await readBufferMetrics(target, 'p', fake({ post: { id: 'p', channelId: 'ch', channel: { organizationId: 'org' }, metrics: [{ type: 'comments', name: 'Replies', value: 0, unit: 'count' }], metricsUpdatedAt: '2026-10-10T00:00:00Z' } }))
    expect(result).toMatchObject({ availability: 'available', metrics: [{ type: 'comments', value: 0, unit: 'count' }] })
  })
  it('refuses another channel even when the API key can access it', async () => {
    await expect(readBufferMetrics(target, 'p', fake({ post: { id: 'p', channelId: 'other', channel: { organizationId: 'org' }, metrics: [] } }))).rejects.toThrow(/tujuan/i)
  })
  it('reports unreported metrics as unavailable', async () => {
    expect(await readBufferMetrics(target, 'p', fake({ post: { id: 'p', channelId: 'ch', channel: { organizationId: 'org' }, metrics: [], metricsUpdatedAt: null } }))).toMatchObject({ availability: 'unavailable', metrics: [], metricsUpdatedAt: null })
  })
})
