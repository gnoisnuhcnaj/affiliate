import type { AutomateToolClient, AutomateToolStageClient } from './types'
import { photoPublicUrl } from '@/lib/r2'

/**
 * Adapt an engine client to the stage model.
 *
 * This function used to exist twice, nearly verbatim — in
 * `app/api/auto-schedule/approve/route.ts` and `.../auto-post/route.ts` — and
 * the copies had already drifted. Two copies means two places to fix when an
 * engine changes what it returns, and only one of them gets fixed.
 *
 * `publishedAt` is passed straight through rather than invented. This engine's
 * read route exposes no publish timestamp and reports null, which is the honest
 * answer; a provider that does know the time gets to use it.
 */
export function toStageClient(client: AutomateToolClient): AutomateToolStageClient {
  return {
    async submitMain(input) {
      const result = await client.submitPost({
        accountId: input.accountId,
        content: input.caption,
        mediaUrls: input.mediaKeys.map(photoPublicUrl),
        scheduledAt: input.scheduledAt,
        ...(input.reply ? { reply: input.reply } : {}),
      })
      return { kind: 'accepted', postId: result.postId }
    },
    async fetchState(postId: string, expectedAccountId?: string) {
      const state = await client.fetchPostState(postId, expectedAccountId)
      if (!state) return null
      return {
        status: state.status,
        releaseUrl: state.releaseUrl,
        // Passed through rather than invented. This engine reports null (its
        // read route has no publish timestamp), which is the honest answer; a
        // provider that DOES know the time gets to use it.
        publishedAt: state.publishedAt,
        ...(state.threadTexts ? { threadTexts: state.threadTexts } : {}),
      }
    },
  }
}
