import { describe, expect, it } from 'vitest'
import { recoveryCandidates } from '@/lib/buffer-recovery-types'
import type { BufferPostSummary } from '@/lib/buffer-read-types'

const post = (id: string, channelId = 'ch'): BufferPostSummary => ({ id, channelId, organizationId: 'org', text: 'Caption', status: 'sent', createdAt: '2026-10-11T10:01:00Z', sentAt: '2026-10-11T10:02:00Z', externalLink: 'https://threads.net/@handle/post/1', assets: [{ source: 'https://buffer-cdn.example/rehost.jpg', mimeType: 'image/jpeg', type: 'image' }] })
const attempt = { channelId: 'ch', organizationId: 'org', submittedAt: '2026-10-11T10:00:00Z', caption: 'Caption', mediaUrls: ['https://r2.example/original.jpg'] }

describe('uncertain publication recovery signals', () => {
  it('recognizes candidates after a lost response without treating rehosted media as proof', () => {
    const candidates = recoveryCandidates([post('accepted')], attempt)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({ captionMatches: true, mediaCountMatches: true, mediaUrlsMatch: false })
  })
  it('keeps multiple candidates visible rather than arbitrarily binding the first', () => {
    expect(recoveryCandidates([post('first'), post('second')], attempt)).toHaveLength(2)
  })
  it('excludes another channel and out-of-window posts', () => {
    expect(recoveryCandidates([post('wrong', 'other'), { ...post('old'), createdAt: '2025-10-11T10:00:00Z' }], attempt)).toEqual([])
  })
  it('uses the immutable submitted caption rather than requiring current drafts to match', () => {
    const [candidate] = recoveryCandidates([post('accepted')], { ...attempt, caption: 'Edited draft after submit' })
    expect(candidate?.captionMatches).toBe(false)
  })
})
