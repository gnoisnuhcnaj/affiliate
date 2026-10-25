import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contentProducts, contents, creators, creatorSpaceImportAttempts, creatorSpaceSubmissionRevisions, creatorSpaceSubmissions, products, teamMembers } from '@/db/schema'
import { downloadDriveMedia } from './drive-media-import'
import { probeStorageObject, r2Configured, uploadImportedMedia } from './r2'
import { parseCreationMethod, productLinkRow, safePhotoFilename } from './photos'
import { encodedMediaKey, stagedObjectKey } from './media-object-key'
import { reserveMediaRegistration, promoteMediaRegistration } from './media-registration'
import { mediaRegistrationOperations } from '@/db/schema'
import { copyMediaObject } from './r2'
import { validateCreatorAssignment } from './api-creators'
import { assignContentTags, parseTagIds, validateContentTags } from './api-tags'
import { stagedMediaSnapshot, type CreatorSpaceMediaStatus, type StagedMediaSnapshot, type ImportProgress } from './creator-space-import-types'

type Attempt = typeof creatorSpaceImportAttempts.$inferSelect
type ImportDeps = { download?: typeof downloadDriveMedia; upload?: typeof uploadImportedMedia; probe?: typeof probeStorageObject; storageReady?: () => boolean }
interface ImportInput { attemptId: string; expectedRevision: number; productIds: string[]; picMemberId: string; creationMethod: string; tagIds?: string[] }

function attemptView(attempt: Attempt, revision: number, sourceRevisionId: string): CreatorSpaceMediaStatus {
  const snapshot = stagedMediaSnapshot(attempt.snapshot)
  if (!snapshot) return { status: 'unknown', attemptId: attempt.id, error: 'Impor lama perlu diperiksa sebelum diulang.' }
  if (snapshot.revision !== revision || snapshot.sourceRevisionId !== sourceRevisionId) return { status: 'stale', attemptId: attempt.id, error: 'Versi kiriman berubah. Periksa media sebelum melanjutkan.' }
  if (attempt.status === 'ready' && attempt.objectKey && snapshot.media) return { status: 'ready', attemptId: attempt.id, kind: snapshot.media.kind, previewUrl: `/${snapshot.media.kind === 'photo' ? 'photos' : 'videos'}/${encodedMediaKey(attempt.objectKey)}` }
  if (attempt.status === 'importing' || attempt.status === 'failed' || attempt.status === 'unknown' || attempt.status === 'stale') return { status: attempt.status, attemptId: attempt.id, error: attempt.error ?? undefined, ...(attempt.progress ? { progress: attempt.progress } : {}) }
  return { status: 'unknown', attemptId: attempt.id, error: 'Status impor perlu diperiksa.' }
}

async function approvedSource(db: DbConnection, id: string, expectedRevision: number) {
  const [row] = await db.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, id))
  if (!row) throw new Error('Kiriman tidak ditemukan')
  if (row.linkedContentId) return { row, revision: null }
  if (row.status !== 'approved') throw new Error('Hanya kiriman Approve dapat diregistrasikan')
  if (row.revision !== expectedRevision) throw new Error('Kiriman sudah berubah')
  await validateCreatorAssignment(db, row.creatorId)
  const [creator] = await db.select().from(creators).where(eq(creators.id, row.creatorId))
  if (!creator || creator.archivedAt || creator.employmentStatus !== 'freelance') throw new Error('Creator tidak aktif')
  const [revision] = await db.select().from(creatorSpaceSubmissionRevisions).where(and(eq(creatorSpaceSubmissionRevisions.submissionId, id), eq(creatorSpaceSubmissionRevisions.sequence, row.latestSequence)))
  if (!revision) throw new Error('Versi approved tidak ditemukan')
  return { row, revision }
}

export async function getCreatorSpaceMediaStatus(db: DbConnection, id: string, expectedRevision: number): Promise<CreatorSpaceMediaStatus> {
  const { row, revision } = await approvedSource(db, id, expectedRevision)
  if (row.linkedContentId) return { status: 'completed', contentId: row.linkedContentId }
  if (!revision) throw new Error('Versi approved tidak ditemukan')
  const [attempt] = await db.select().from(creatorSpaceImportAttempts).where(eq(creatorSpaceImportAttempts.submissionId, id)).orderBy(desc(creatorSpaceImportAttempts.createdAt), desc(creatorSpaceImportAttempts.id)).limit(1)
  return attempt ? attemptView(attempt, row.revision, revision.id) : { status: 'idle' }
}

export async function stageCreatorSpaceMedia(db: DbConnection, id: string, expectedRevision: number, deps: ImportDeps = {}): Promise<CreatorSpaceMediaStatus> {
  if (!(deps.storageReady ?? r2Configured)()) throw new Error('Object storage belum dikonfigurasi')
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    const { row, revision } = await approvedSource(tx as DbConnection, id, expectedRevision)
    if (row.linkedContentId) return { view: { status: 'completed', contentId: row.linkedContentId } as CreatorSpaceMediaStatus }
    if (!revision) throw new Error('Versi approved tidak ditemukan')
    const [active] = await tx.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.submissionId, id), inArray(creatorSpaceImportAttempts.status, ['importing', 'unknown', 'ready', 'stale']))).orderBy(desc(creatorSpaceImportAttempts.createdAt)).limit(1)
    if (active) return { view: attemptView(active, row.revision, revision.id) }
    const attemptId = nanoid()
    const snapshot: StagedMediaSnapshot = { format: 'staged-media-v1', revision: row.revision, sourceRevisionId: revision.id, creatorId: row.creatorId }
    await tx.insert(creatorSpaceImportAttempts).values({ id: attemptId, submissionId: id, status: 'importing', snapshot })
    return { attemptId, snapshot, driveUrl: revision.driveUrl }
  })
  if ('view' in claim && claim.view) return claim.view
  if (!('attemptId' in claim) || !claim.attemptId || !claim.snapshot || !claim.driveUrl) throw new Error('Impor belum dapat dimulai')
  let media: Awaited<ReturnType<typeof downloadDriveMedia>> | undefined
  let key: string | undefined
  let uploadStarted = false
  let uploaded = false
  let lastProgressAt = 0
  const report = async (progress: ImportProgress) => {
    try { await db.update(creatorSpaceImportAttempts).set({ progress }).where(and(eq(creatorSpaceImportAttempts.id, claim.attemptId), eq(creatorSpaceImportAttempts.status, 'importing'))) } catch { /* Telemetry must not change the upload outcome. */ }
  }
  try {
    await report({ stage: 'downloading' })
    media = await (deps.download ?? downloadDriveMedia)(claim.driveUrl, async bytes => {
      if (Date.now() - lastProgressAt < 1000) return
      lastProgressAt = Date.now()
      await report({ stage: 'downloading', ...bytes })
    })
    await report({ stage: 'validating' })
    key = stagedObjectKey(claim.attemptId, nanoid(), media.extension)
    const snapshot: StagedMediaSnapshot = { ...claim.snapshot, media: { kind: media.kind, mime: media.mime, extension: media.extension, size: media.size } }
    await db.update(creatorSpaceImportAttempts).set({ objectKey: key, snapshot, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceImportAttempts.id, claim.attemptId))
    await report({ stage: 'uploading' })
    uploadStarted = true
    await (deps.upload ?? uploadImportedMedia)(key, media.filename, media.mime, media.size)
    uploaded = true
    await report({ stage: 'confirming' })
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
      const { row, revision } = await approvedSource(tx as DbConnection, id, expectedRevision)
      if (row.linkedContentId || revision?.id !== snapshot.sourceRevisionId || row.creatorId !== snapshot.creatorId) throw new Error('Versi impor berubah')
      await tx.update(creatorSpaceImportAttempts).set({ status: 'ready', updatedAt: new Date().toISOString() }).where(and(eq(creatorSpaceImportAttempts.id, claim.attemptId), eq(creatorSpaceImportAttempts.status, 'importing')))
    })
    return { status: 'ready', attemptId: claim.attemptId, kind: media.kind, previewUrl: `/${media.kind === 'photo' ? 'photos' : 'videos'}/${encodedMediaKey(key)}` }
  } catch {
    // Only this writer inspects its finished PUT; status reads never recover active writers.
    const status = uploadStarted ? 'unknown' : 'failed'
    if (uploadStarted && !uploaded && key) {
      // A rejected PUT can still finish remotely after a timeout. HEAD is diagnostic,
      // not permission to start a second writer or delete the first writer's object.
      try { await (deps.probe ?? probeStorageObject)(key) } catch { /* Outcome remains unknown. */ }
    }
    try {
      const [attempt] = await db.select().from(creatorSpaceImportAttempts).where(eq(creatorSpaceImportAttempts.id, claim.attemptId))
      if (attempt?.status === 'ready' || attempt?.status === 'completed') return await getCreatorSpaceMediaStatus(db, id, expectedRevision)
      await db.update(creatorSpaceImportAttempts).set({ status, error: status === 'failed' ? 'File tidak dapat diimpor; periksa akses Drive publik, format, ukuran dan koneksi.' : 'Hasil upload belum pasti; periksa status sebelum mengulangi.', updatedAt: new Date().toISOString() }).where(and(eq(creatorSpaceImportAttempts.id, claim.attemptId), eq(creatorSpaceImportAttempts.status, 'importing')))
    } catch { /* Persisted importing remains blocked if the DB cannot confirm the outcome. */ }
    return { status: status === 'failed' ? 'failed' : 'unknown', attemptId: claim.attemptId, error: status === 'failed' ? 'File tidak dapat diimpor; periksa akses Drive publik dan format media.' : 'Hasil upload belum pasti — jangan ulangi sebelum diperiksa.' }
  } finally { try { await media?.cleanup() } catch { /* Temporary cleanup must not invalidate a successful upload. */ } }
}

export async function registerCreatorSpaceContent(db: DbConnection, submissionId: string, input: ImportInput, deps: { copy?: typeof copyMediaObject; identity?: typeof import('./r2').mediaObjectIdentity } = {}) {
  const tagIds = parseTagIds(input.tagIds ?? [])
  const method = parseCreationMethod(input.creationMethod)
  if (!method || !input.productIds.length || input.productIds.length > 30 || new Set(input.productIds).size !== input.productIds.length) throw new Error('Pilih metode creation dan produk yang valid')
  const source = await approvedSource(db, submissionId, input.expectedRevision)
  const [staged] = await db.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.id, input.attemptId), eq(creatorSpaceImportAttempts.submissionId, submissionId)))
  if (!staged) throw new Error('Upload tidak ditemukan untuk kiriman ini')
  if (source.row.linkedContentId && staged.contentId === source.row.linkedContentId && staged.status === 'completed') return { contentId: staged.contentId, alreadyRegistered: true }
  const stagedSnapshot = stagedMediaSnapshot(staged.snapshot)
  if (staged.status !== 'ready' || !staged.objectKey || !stagedSnapshot?.media || stagedSnapshot.revision !== source.row.revision || stagedSnapshot.sourceRevisionId !== source.revision?.id) throw new Error('Versi upload tidak cocok atau belum siap')
  await validateContentTags(db, tagIds)
  const [validatedPic] = await db.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId))
  const validatedProducts = await db.select().from(products).where(inArray(products.id, input.productIds))
  if (!validatedPic || validatedPic.type !== 'human' || validatedPic.status !== 'active' || validatedProducts.length !== input.productIds.length || validatedProducts.some((product) => product.brand.trim().toLowerCase() !== source.row.brand.toLowerCase())) throw new Error('PIC atau produk/brand tidak cocok')
  const reservation = await reserveMediaRegistration(db, `drive-${input.attemptId}`, `submission:${submissionId}`, stagedSnapshot.media.kind === 'video' ? 'reel' : 'single_photo', JSON.stringify(input), [staged.objectKey])
  try {
    await promoteMediaRegistration(db, reservation.operation.id, reservation.operation.ownerId, deps)
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
      await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
      await tx.execute(sql`select pg_advisory_xact_lock(74294)`)
      const { row, revision } = await approvedSource(tx as DbConnection, submissionId, input.expectedRevision)
      const [attempt] = await tx.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.id, input.attemptId), eq(creatorSpaceImportAttempts.submissionId, submissionId)))
      if (!attempt) throw new Error('Upload tidak ditemukan untuk kiriman ini')
      if (row.linkedContentId) {
        if (attempt.contentId !== row.linkedContentId || attempt.status !== 'completed') throw new Error('Kiriman sudah terdaftar melalui upload lain')
        return { contentId: row.linkedContentId, alreadyRegistered: true }
      }
      const snapshot = stagedMediaSnapshot(attempt.snapshot)
      if (attempt.status !== 'ready' || !attempt.objectKey || !safePhotoFilename(attempt.objectKey) || !snapshot?.media || !attempt.objectKey.endsWith(`.${snapshot.media.extension}`)) throw new Error('Klik Mulai Upload dan tunggu upload selesai sebelum Simpan Register')
      if (snapshot.revision !== row.revision || snapshot.sourceRevisionId !== revision?.id || snapshot.creatorId !== row.creatorId) throw new Error('Versi upload tidak cocok dengan kiriman')
      const [pic] = await tx.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId))
      const selected = await tx.select().from(products).where(inArray(products.id, input.productIds))
      if (!pic || pic.type !== 'human' || pic.status !== 'active' || selected.length !== input.productIds.length || selected.some((product) => product.brand.trim().toLowerCase() !== row.brand.toLowerCase())) throw new Error('PIC atau produk/brand tidak cocok')
      await validateContentTags(tx as DbConnection, tagIds)
      const id = reservation.operation.contentId, kind = snapshot.media.kind === 'video' ? 'reel' : 'single_photo'
      const finalKey = reservation.snapshot.media[0].targetKey
      await tx.insert(contents).values({ id, creatorId: row.creatorId, filename: kind === 'reel' ? '' : finalKey, videoFilename: kind === 'reel' ? finalKey : null, jenis: kind, contentCode: reservation.operation.contentCode, creationMethod: method, picMemberId: pic.id, picName: pic.name })
      await assignContentTags(tx as DbConnection, id, tagIds)
      const byId = new Map(selected.map((product) => [product.id, product]))
      await tx.insert(contentProducts).values(input.productIds.map((productId, index) => ({ id: nanoid(), contentId: id, ...productLinkRow(byId.get(productId)!, index + 1) })))
      await tx.update(creatorSpaceSubmissions).set({ linkedContentId: id, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceSubmissions.id, submissionId))
      await tx.update(creatorSpaceImportAttempts).set({ status: 'completed', contentId: id, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceImportAttempts.id, input.attemptId))
      await tx.update(mediaRegistrationOperations).set({ status: 'completed', updatedAt: new Date().toISOString() }).where(eq(mediaRegistrationOperations.id, reservation.operation.id))
      return { contentId: id, alreadyRegistered: false }
    })
  } catch (error) {
    // A lost commit response is reconciled read-only; never remove media on this path.
    try {
      const [row] = await db.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, submissionId))
      const [attempt] = await db.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.id, input.attemptId), eq(creatorSpaceImportAttempts.submissionId, submissionId)))
      if (row?.linkedContentId && attempt?.status === 'completed' && attempt.contentId === row.linkedContentId) return { contentId: row.linkedContentId, alreadyRegistered: true }
    } catch { /* Preserve the attempt and object when readback is unavailable. */ }
    throw error
  }
}
