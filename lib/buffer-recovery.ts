import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { autoSchedulePublications, autoScheduleQueue, autoScheduleStages, unggahans } from '@/db/schema'
import { ensureLegacyBufferConnection, resolveBufferConnection } from './buffer-connections'
import { readBufferPosts, createBufferClient } from './automate-tools/buffer'
import { recoveryCandidates } from './buffer-recovery-types'
import { contentMediaKeys } from './publication-media'
import { photoPublicUrl } from './r2'
import { reconcileInFlight } from './publication-reconcile'
import { toStageClient } from './automate-tools/stage-adapter'

async function recoveryTarget(db: DbConnection, queueId: string) {
  await ensureLegacyBufferConnection(db)
  const [stage] = await db.select().from(autoScheduleStages).where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main'))).limit(1)
  if (!stage || stage.providerId !== 'buffer' || !stage.providerAccountId || !stage.providerOrganizationId) throw new Error('Percobaan Buffer tidak memiliki tujuan yang dapat diperiksa')
  const credential = await resolveBufferConnection(db, stage.bufferConnectionId, true)
  if (!credential || credential.organizationId !== stage.providerOrganizationId) throw new Error('Organisasi Buffer berbeda dari percobaan ini')
  return { stage, target: { apiKey: credential.secret, organizationId: stage.providerOrganizationId, channelId: stage.providerAccountId } }
}

export async function findBufferRecovery(db: DbConnection, queueId: string) {
  const { stage, target } = await recoveryTarget(db, queueId)
  const [row] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, queueId)).limit(1)
  if (!row) throw new Error('Baris tidak ditemukan')
  const [draft] = await db.select({ caption: autoSchedulePublications.caption }).from(autoSchedulePublications).where(eq(autoSchedulePublications.contentId, row.contentId)).limit(1)
  const snapshot = stage.submissionSnapshot
  const caption = snapshot?.caption ?? draft?.caption ?? row.caption
  const mediaUrls = snapshot?.mediaUrls ?? (await contentMediaKeys(db, row.contentId)).map(photoPublicUrl)
  const submittedAt = stage.submittedAt ?? stage.updatedAt
  let cursor: string | undefined
  const candidates = []
  for (let page = 0; page < 3; page++) {
    const result = await readBufferPosts(target, { cursor })
    candidates.push(...recoveryCandidates(result.posts, { channelId: target.channelId, organizationId: target.organizationId, submittedAt, caption, mediaUrls }))
    if (!result.nextCursor) break
    cursor = result.nextCursor
  }
  return { queueId, attemptToken: stage.attemptToken, status: stage.status, legacySnapshot: !snapshot, candidates, requiresConfirmation: true }
}

/** Attach an already-existing provider post only after the operator confirms it. */
export async function confirmBufferRecovery(db: DbConnection, input: { queueId: string; attemptToken: string; postId: string }) {
  const found = await findBufferRecovery(db, input.queueId)
  const candidate = found.candidates.find((post) => post.id === input.postId)
  if (!candidate) throw new Error('Postingan tidak cocok dengan target/waktu percobaan')
  const { stage, target } = await recoveryTarget(db, input.queueId)
  if (stage.attemptToken !== input.attemptToken || stage.method === 'manual') throw new Error('Percobaan sudah berubah atau dikoreksi manual')
  if (stage.externalId) {
    if (stage.externalId !== input.postId) throw new Error('Percobaan sudah dikaitkan ke postingan lain')
  } else {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
      const scope = await resolveBufferConnection(tx as DbConnection, stage.bufferConnectionId, true)
      if (scope?.organizationId !== target.organizationId) throw new Error('Organisasi sudah berubah')
      const existing = await tx.select({ id: autoScheduleStages.id }).from(autoScheduleStages).where(and(eq(autoScheduleStages.providerId, 'buffer'), eq(autoScheduleStages.providerOrganizationId, target.organizationId), stage.bufferConnectionId ? eq(autoScheduleStages.bufferConnectionId, stage.bufferConnectionId) : isNull(autoScheduleStages.bufferConnectionId), eq(autoScheduleStages.externalId, input.postId)))
      if (existing.some((row) => row.id !== stage.id)) throw new Error('Postingan sudah dipakai percobaan lain')
      const updated = await tx.update(autoScheduleStages).set({ externalId: input.postId, status: 'progress', failureCode: null, failureMessage: null }).where(and(
        eq(autoScheduleStages.id, stage.id), eq(autoScheduleStages.attemptToken, input.attemptToken), isNull(autoScheduleStages.externalId), inArray(autoScheduleStages.status, ['unknown', 'submitting']),
      )).returning()
      if (updated.length === 0) throw new Error('Percobaan sudah berubah — muat ulang')
    })
  }
  const client = createBufferClient({ apiKey: target.apiKey, organizationId: target.organizationId })
  const outcomes = await reconcileInFlight(db, toStageClient(client), 'buffer', target.organizationId, stage.bufferConnectionId ?? undefined)
  // Recovery records the actual provider caption, not an edited draft.
  const [queue] = await db.select().from(autoScheduleQueue).where(eq(autoScheduleQueue.id, input.queueId)).limit(1)
  if (queue?.unggahanId) await db.update(unggahans).set({ caption: candidate.text }).where(eq(unggahans.id, queue.unggahanId))
  return { ok: true, outcomes: outcomes.filter((outcome) => outcome.queueId === input.queueId) }
}
