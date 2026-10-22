import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { mediaRegistrationOperations, stagedMediaUploads } from '@/db/schema'
import { formatContentCode } from './photos'
import { finalContentObjectKey, safeMediaObjectKey } from './media-object-key'

import { copyMediaObject, mediaObjectIdentity, type MediaObjectIdentity } from './r2'

export interface RegistrationMedia { sourceKey: string; targetKey: string; sourceIdentity?: MediaObjectIdentity; copied?: boolean; copyAttempted?: boolean }
export interface RegistrationSnapshot { fingerprint: string; media: RegistrationMedia[] }

export function registrationSnapshot(value: unknown): RegistrationSnapshot {
  if (!value || typeof value !== 'object') throw new Error('Snapshot registrasi tidak valid')
  const row = value as Record<string, unknown>
  if (typeof row.fingerprint !== 'string' || !Array.isArray(row.media)) throw new Error('Snapshot registrasi tidak valid')
  const media = row.media.map((entry: unknown): RegistrationMedia => {
    if (!entry || typeof entry !== 'object') throw new Error('Snapshot media tidak valid')
    const item = entry as Record<string, unknown>
    if (typeof item.sourceKey !== 'string' || typeof item.targetKey !== 'string' || !safeMediaObjectKey(item.sourceKey) || !safeMediaObjectKey(item.targetKey)) throw new Error('Snapshot key media tidak valid')
    const result: RegistrationMedia = { sourceKey: item.sourceKey, targetKey: item.targetKey }
    if (item.sourceIdentity !== undefined) {
      const identity = item.sourceIdentity as Partial<MediaObjectIdentity> | null
      if (!identity || typeof identity.etag !== 'string' || !identity.etag || typeof identity.size !== 'number' || identity.size <= 0 || typeof identity.contentType !== 'string') throw new Error('Snapshot identitas media tidak valid')
      result.sourceIdentity = { etag: identity.etag, size: identity.size, contentType: identity.contentType }
    }
    if (item.copied !== undefined && typeof item.copied !== 'boolean') throw new Error('Snapshot progres media tidak valid')
    if (item.copied !== undefined) result.copied = item.copied === true
    if (item.copyAttempted !== undefined && typeof item.copyAttempted !== 'boolean') throw new Error('Snapshot percobaan copy tidak valid')
    if (item.copyAttempted !== undefined) result.copyAttempted = item.copyAttempted === true
    return result
  })
  return { fingerprint: row.fingerprint, media }
}

export async function reserveMediaRegistration(db: DbConnection, operationId: string, ownerId: string, jenis: string, fingerprint: string, sourceKeys: string[]) {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(operationId) || sourceKeys.some((key) => !safeMediaObjectKey(key))) throw new Error('Identitas operasi atau media tidak valid')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`media-register:${operationId}`}))`)
    const [existing] = await tx.select().from(mediaRegistrationOperations).where(eq(mediaRegistrationOperations.id, operationId))
    if (existing) {
      const snapshot = registrationSnapshot(existing.snapshot)
      if (existing.ownerId !== ownerId || snapshot.fingerprint !== fingerprint || JSON.stringify(snapshot.media.map((item) => item.sourceKey)) !== JSON.stringify(sourceKeys)) throw new Error('Operasi registrasi tidak cocok')
      return { operation: existing, snapshot, fresh: false }
    }
    await tx.execute(sql`select pg_advisory_xact_lock(74294)`)
    await tx.execute(sql`select setval('content_code_number_seq', greatest((select last_value from content_code_number_seq), coalesce((select max(cast(split_part(content_code, '-', 1) as bigint)) from contents where content_code ~ '^[0-9]+-[SCR]$'), 0)), true) where exists(select 1 from contents where content_code ~ '^[0-9]+-[SCR]$')`)
    const result = await tx.execute(sql`select nextval('content_code_number_seq') as number`)
    const rows = 'rows' in result ? result.rows : result
    const number = Number((rows as Array<{ number: string | number }>)[0].number)
    const contentCode = formatContentCode(number, jenis)
    const snapshot: RegistrationSnapshot = { fingerprint, media: sourceKeys.map((sourceKey, index) => ({ sourceKey, targetKey: finalContentObjectKey(contentCode, index + 1, nanoid(), sourceKey.split('.').pop() ?? '') })) }
    const [operation] = await tx.insert(mediaRegistrationOperations).values({ id: operationId, ownerId, contentId: nanoid(), contentCode, status: 'reserved', snapshot }).returning()
    return { operation, snapshot, fresh: true }
  })
}

export async function claimMediaPromotion(db: DbConnection, operationId: string, ownerId: string): Promise<boolean> {
  const rows = await db.update(mediaRegistrationOperations).set({ status: 'promoting', updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.ownerId, ownerId), inArray(mediaRegistrationOperations.status, ['reserved', 'retryable', 'ready_to_commit']))).returning()
  return rows.length === 1
}

export async function reconcileMediaRegistration(db: DbConnection, operationId: string, ownerId: string, identity = mediaObjectIdentity) {
  const [operation] = await db.select().from(mediaRegistrationOperations).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.ownerId, ownerId)))
  if (!operation) throw new Error('Operasi media tidak ditemukan')
  if (operation.status === 'completed') return true
  if (!['staging', 'promoting', 'retryable'].includes(operation.status)) return false
  const snapshot = registrationSnapshot(operation.snapshot)
  if (operation.status === 'staging') {
    for (const item of snapshot.media) {
      const [upload] = await db.select().from(stagedMediaUploads).where(and(eq(stagedMediaUploads.key, item.sourceKey), eq(stagedMediaUploads.ownerId, ownerId)))
      const object = await identity(item.sourceKey)
      const metadata = upload?.metadata as { size?: unknown; mime?: unknown } | undefined
      if (!upload || !object || metadata?.size !== object.size || metadata?.mime !== object.contentType || (upload.operationId && upload.operationId !== operationId) || !['uploading', 'ready'].includes(upload.status)) return false
    }
    return db.transaction(async (tx) => {
      const claimed = await tx.update(mediaRegistrationOperations).set({ status: 'reserved', error: null, updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.ownerId, ownerId), eq(mediaRegistrationOperations.status, 'staging'), eq(mediaRegistrationOperations.snapshot, operation.snapshot))).returning()
      if (claimed.length !== 1) return false
      for (const item of snapshot.media) {
        const claimedUpload = await tx.update(stagedMediaUploads).set({ status: 'ready', operationId }).where(and(eq(stagedMediaUploads.key, item.sourceKey), eq(stagedMediaUploads.ownerId, ownerId), inArray(stagedMediaUploads.status, ['uploading', 'ready']), isNull(stagedMediaUploads.operationId))).returning()
        if (claimedUpload.length !== 1) throw new Error('Staging berubah selama rekonsiliasi')
      }
      return true
    })
  }
  // Operator confirms the application writer stopped. Previously-issued remote copies
  // still cannot be restarted on HEAD absence; untouched slots may safely continue.
  let allCopied = true
  for (const item of snapshot.media) {
    const source = await identity(item.sourceKey)
    if (!source) return false
    if (item.sourceIdentity && (source.etag !== item.sourceIdentity.etag || source.size !== item.sourceIdentity.size || source.contentType !== item.sourceIdentity.contentType)) return false
    const target = await identity(item.targetKey)
    if (!target) {
      if (item.copyAttempted) return false
      allCopied = false
      continue
    }
    if (!item.sourceIdentity || !item.copyAttempted || target.size !== source.size || target.contentType !== source.contentType || !((target.sourceEtag === source.etag && target.sourceKey === item.sourceKey) || (!target.sourceEtag && target.etag === source.etag))) return false
    item.copied = true
  }
  const changed = await db.update(mediaRegistrationOperations).set({ status: allCopied ? 'ready_to_commit' : 'retryable', snapshot, error: null, updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.ownerId, ownerId), eq(mediaRegistrationOperations.status, operation.status), eq(mediaRegistrationOperations.snapshot, operation.snapshot))).returning()
  return changed.length === 1
}

export async function promoteMediaRegistration(db: DbConnection, operationId: string, ownerId: string, deps: { identity?: typeof mediaObjectIdentity; copy?: typeof copyMediaObject } = {}) {
  if (!(await claimMediaPromotion(db, operationId, ownerId))) throw new Error('Operasi media masih berjalan atau perlu rekonsiliasi operator')
  const identity = deps.identity ?? mediaObjectIdentity
  const copy = deps.copy ?? copyMediaObject
  const [operation] = await db.select().from(mediaRegistrationOperations).where(eq(mediaRegistrationOperations.id, operationId))
  const snapshot = registrationSnapshot(operation.snapshot)
  try {
    for (const item of snapshot.media) {
      const source = await identity(item.sourceKey)
      if (!source) throw new Error('Sumber media tidak ditemukan')
      if (item.sourceIdentity && JSON.stringify(item.sourceIdentity) !== JSON.stringify(source)) throw new Error('Sumber media berubah')
      if (!item.sourceIdentity) {
        item.sourceIdentity = source
        await db.update(mediaRegistrationOperations).set({ snapshot }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.status, 'promoting')))
      }
      const target = await identity(item.targetKey)
      if (target) {
        if (target.size !== source.size || target.contentType !== source.contentType || !((target.sourceEtag === source.etag && target.sourceKey === item.sourceKey) || (!target.sourceEtag && target.etag === source.etag))) throw new Error('Target media tidak cocok; perlu pemeriksaan')
      } else {
        if (item.copyAttempted) throw new Error('Copy sebelumnya belum pasti; target belum tersedia, perlu rekonsiliasi operator')
        item.copyAttempted = true
        await db.update(mediaRegistrationOperations).set({ snapshot }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.status, 'promoting')))
        await copy(item.sourceKey, item.targetKey, item.sourceIdentity)
        const verified = await identity(item.targetKey)
        if (!verified || verified.size !== source.size || verified.contentType !== source.contentType) throw new Error('Hasil copy belum terverifikasi')
      }
      item.copied = true
      await db.update(mediaRegistrationOperations).set({ snapshot, updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.status, 'promoting')))
    }
    await db.update(mediaRegistrationOperations).set({ status: 'ready_to_commit', error: null, snapshot, updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.status, 'promoting')))
    return { operation, snapshot }
  } catch (error) {
    // Only the owning writer releases itself after exiting; a crashed writer stays blocked.
    await db.update(mediaRegistrationOperations).set({ status: 'retryable', error: 'Promosi belum selesai; coba ulang operasi yang sama untuk memeriksa objek.', snapshot, updatedAt: new Date().toISOString() }).where(and(eq(mediaRegistrationOperations.id, operationId), eq(mediaRegistrationOperations.status, 'promoting')))
    throw error
  }
}
