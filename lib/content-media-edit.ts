import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { stagedMediaUploads } from '@/db/schema'
import { finalContentObjectKey, safeMediaObjectKey } from './media-object-key'
import { copyMediaObject, mediaObjectIdentity } from './r2'

/** Existing attached keys can be reordered; new keys must be owned, ready staging. */
export async function promoteEditedContentMedia(db: DbConnection, contentCode: string, ownerId: string, attachedKeys: Set<string>, proposed: string[]) {
  if (new Set(proposed).size !== proposed.length) throw new Error('Media tidak boleh diduplikasi')
  const replacements = new Map<string, string>()
  for (const [index, source] of proposed.entries()) {
    if (!safeMediaObjectKey(source)) throw new Error('Key media tidak valid')
    if (attachedKeys.has(source)) continue
    const [existing] = await db.select().from(stagedMediaUploads).where(eq(stagedMediaUploads.key, source))
    if (!existing || existing.ownerId !== ownerId) throw new Error('Media bukan milik Anda')
    const metadata = existing.metadata && typeof existing.metadata === 'object' ? existing.metadata as Record<string, unknown> : {}
    if (existing.operationId) {
      if (metadata.contentCode !== contentCode || typeof metadata.targetKey !== 'string' || !safeMediaObjectKey(metadata.targetKey) || existing.status !== 'promoted') throw new Error('Promosi media masih berjalan atau perlu pemeriksaan')
      const targetObject = await mediaObjectIdentity(metadata.targetKey)
      if (!targetObject) throw new Error('Target promosi belum ditemukan')
      replacements.set(source, metadata.targetKey)
      continue
    }
    const operationId = `edit-${nanoid()}`
    const target = finalContentObjectKey(contentCode, index + 1, nanoid(), source.split('.').pop() ?? '')
    const claimed = await db.update(stagedMediaUploads).set({ operationId, metadata: { ...metadata, targetKey: target, contentCode }, updatedAt: new Date().toISOString() }).where(and(eq(stagedMediaUploads.key, source), eq(stagedMediaUploads.ownerId, ownerId), eq(stagedMediaUploads.status, 'ready'), isNull(stagedMediaUploads.operationId))).returning()
    if (claimed.length !== 1) throw new Error('Media baru bukan upload milik Anda atau sudah digunakan')
    // Keep source/claim on uncertain copy; never delete or blindly retry.
    await copyMediaObject(source, target)
    await db.update(stagedMediaUploads).set({ status: 'promoted', updatedAt: new Date().toISOString() }).where(and(eq(stagedMediaUploads.key, source), eq(stagedMediaUploads.operationId, operationId)))
    replacements.set(source, target)
  }
  return replacements
}
