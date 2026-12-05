import type { BufferPostSummary } from './buffer-read-types'

export interface MobileExecutionState {
  state: 'claimed' | 'running'
  claimHash: string
  fence: number
  bridgeId: string
  bridgeGeneration: number
  deviceSerial: string
  claimedAt: string
  leaseExpiresAt: string
  lastRenewedAt: string
}

export interface SubmissionSnapshot {
  version: 1
  caption: string
  reply?: string
  publicationMode?: 'threads_bundle' | 'mobile_device'
  mediaKeys: string[]
  mediaUrls: string[]
  draftRevision: number
  providerId: string
  channelId: string
  organizationId: string | null
  connectionId?: string
  deviceId?: string
  deviceSlotNumber?: 1 | 2
  identityUsername?: string
  execution?: MobileExecutionState | null
  lastFailureScreenshotKey?: string | null
}
export interface RecoveryCandidate extends BufferPostSummary {
  captionMatches: boolean
  mediaCountMatches: boolean
  mediaUrlsMatch: boolean
}

/** Candidate signals are not proof of identity: Buffer may rehost media URLs. */
export function recoveryCandidates(posts: BufferPostSummary[], input: {
  channelId: string; organizationId: string; submittedAt: string; caption: string; mediaUrls: string[]
}): RecoveryCandidate[] {
  const started = Date.parse(input.submittedAt)
  if (!Number.isFinite(started)) return []
  return posts.filter((post) => {
    const created = Date.parse(post.createdAt)
    return post.channelId === input.channelId && post.organizationId === input.organizationId && Number.isFinite(created)
      && created >= started - 5 * 60_000 && created <= started + 60 * 60_000
  }).map((post) => ({
    ...post,
    captionMatches: post.text.trim().replace(/\s+/g, ' ') === input.caption.trim().replace(/\s+/g, ' '),
    mediaCountMatches: post.assets.length === input.mediaUrls.length,
    mediaUrlsMatch: post.assets.length === input.mediaUrls.length && post.assets.every((asset, index) => asset.source === input.mediaUrls[index]),
  }))
}
