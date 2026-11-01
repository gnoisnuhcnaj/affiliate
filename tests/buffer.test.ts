import { describe, expect, it } from 'vitest'
import { createBufferClient, inspectBufferAccount } from '@/lib/automate-tools/buffer'

const channel = { id: 'ch', organizationId: 'org', service: 'threads', type: 'profile', serviceId: 'native', name: 'Display', displayName: 'Display', externalLink: 'https://www.threads.net/@handle', isDisconnected: false, isLocked: false }
function fake(responses: unknown[]) {
  const calls: { query: string; variables?: Record<string, unknown> }[] = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)))
    return Response.json(responses.shift())
  }) as typeof fetch
  return { fetchImpl, calls }
}

describe('Buffer publishing contract', () => {
  it('inspects organizations without guessing a selection', async () => {
    const api = fake([{ data: { account: { id: 'owner', organizations: [{ id: 'org', name: 'Team' }, { id: 'other', name: 'Other' }] } } }])
    expect(await inspectBufferAccount('dummy', { fetchImpl: api.fetchImpl })).toEqual({ id: 'owner', organizations: [{ id: 'org', name: 'Team' }, { id: 'other', name: 'Other' }] })
  })
  it('uses channel native IDs and only derives handles from actual social links', async () => {
    const api = fake([{ data: { channels: [channel, { ...channel, id: 'fb', service: 'facebook', type: 'page', name: 'Page Name', externalLink: 'https://facebook.com/page' }, { ...channel, id: 'group', service: 'facebook', type: 'group' }] } }])
    const client = createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl: api.fetchImpl })
    expect(await client.listAccounts()).toMatchObject([{ id: 'ch', profile: 'handle', nativeAccountId: 'native' }, { id: 'fb', profile: null }])
    expect(api.calls[0]?.variables).toEqual({ organizationId: 'org' })
  })
  it('publishes now with ordered image attachments and notifies acceptance, not publication', async () => {
    const api = fake([{ data: { channels: [channel] } }, { data: { createPost: { __typename: 'PostActionSuccess', post: { id: 'buffer-post', channelId: 'ch', status: 'sending', externalLink: null } } } }])
    const client = createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl: api.fetchImpl })
    expect(await client.submitPost({ accountId: 'ch', content: 'Caption', scheduledAt: '2026-10-11T00:00:00Z', mediaUrls: ['https://media.example/a.jpg', 'https://media.example/b.png'] })).toEqual({ postId: 'buffer-post', accountId: 'ch' })
    expect(api.calls[1]?.variables?.input).toEqual({ channelId: 'ch', text: 'Caption', schedulingType: 'automatic', mode: 'customScheduled', dueAt: '2026-10-11T00:00:00Z', assets: [{ image: { url: 'https://media.example/a.jpg' } }, { image: { url: 'https://media.example/b.png' } }] })
  })
  it('reads sent status without fabricating a native post ID', async () => {
    const api = fake([{ data: { post: { id: 'p', channelId: 'ch', channelService: 'threads', status: 'sent', externalLink: 'https://threads.net/@handle/post/1', sentAt: '2026-10-11T00:00:00Z' } } }, { data: { channels: [channel] } }])
    const state = await createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl: api.fetchImpl }).fetchPostState('p')
    expect(state).toMatchObject({ status: 'published', releaseId: null, releaseUrl: 'https://threads.net/@handle/post/1' })
  })
  it('marks transport failure after a mutation as uncertain and never retries it', async () => {
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls === 1) return Response.json({ data: { channels: [channel] } })
      throw new Error('timeout')
    }) as typeof fetch
    const client = createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl })
    await expect(client.submitPost({ accountId: 'ch', content: 'Caption', scheduledAt: 'now' })).rejects.toMatchObject({ uncertain: true })
    expect(calls).toBe(2)
  })
  it('keeps partial GraphQL mutation failures uncertain instead of inviting duplicate retries', async () => {
    const api = fake([{ data: { channels: [channel] } }, { errors: [{ message: 'resolver failed after submit' }], data: { createPost: null } }])
    await expect(createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl: api.fetchImpl }).submitPost({ accountId: 'ch', content: 'Caption', scheduledAt: 'now' })).rejects.toMatchObject({ uncertain: true })
  })
  it('does not publish mixed media, disconnected channels, or a channel from another organization', async () => {
    for (const values of [
      { channels: [channel], media: ['https://media.example/a.jpg', 'https://media.example/b.mp4'] },
      { channels: [{ ...channel, isDisconnected: true }], media: [] },
      { channels: [{ ...channel, organizationId: 'wrong' }], media: [] },
    ]) {
      const api = fake([{ data: { channels: values.channels } }])
      await expect(createBufferClient({ apiKey: 'dummy', organizationId: 'org', fetchImpl: api.fetchImpl }).submitPost({ accountId: 'ch', content: 'Caption', scheduledAt: 'now', mediaUrls: values.media })).rejects.toThrow()
      expect(api.calls).toHaveLength(1)
    }
  })
  it('sanitizes GraphQL errors, even on HTTP 200', async () => {
    const api = fake([{ errors: [{ message: 'private-secret-dummy' }] }])
    await expect(inspectBufferAccount('dummy', { fetchImpl: api.fetchImpl })).rejects.toThrow('Buffer menolak')
    const next = fake([{ errors: [{ message: 'private-secret-dummy' }] }])
    await expect(inspectBufferAccount('dummy', { fetchImpl: next.fetchImpl })).rejects.not.toThrow('private-secret-dummy')
  })
})
