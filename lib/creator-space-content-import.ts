import 'server-only'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, autoSchedulePublications, contentProducts, contentSlides, contents, creators, creatorSpaceImportAttempts, creatorSpaceSubmissionRevisions, creatorSpaceSubmissions, products, stagedMediaUploads, teamMembers } from '@/db/schema'
import { buildQueueForContent } from './api-auto-schedule'
import { accountIdentityKey, normalizeUsername } from './auto-schedule'
import { getOrCreatePublication } from './publication-draft'
import { downloadDriveMedia } from './drive-media-import'
import { mediaObjectIdentity, probeStorageObject, r2Configured, uploadImportedMedia } from './r2'
import { encodedMediaKey, safeMediaObjectKey, stagedObjectKey } from './media-object-key'
import { canonicalDriveSourceUrl } from './drive-folder'
import { deriveJenis, parseCreationMethod, productLinkRow } from './photos'
import { parseCreatorSpaceMediaSnapshot } from './creator-space-types'
import { reserveMediaRegistration, promoteMediaRegistration } from './media-registration'
import { mediaRegistrationOperations } from '@/db/schema'
import { copyMediaObject } from './r2'
import { validateCreatorAssignment } from './api-creators'
import { assignContentTags, parseTagIds, validateContentTags } from './api-tags'
import { creatorSpaceSnapshotImport, stagedMediaSnapshot, type CreatorSpaceMediaStatus, type StagedMediaSnapshot, type ImportProgress, type CreatorSpaceSnapshotReadyMedia } from './creator-space-import-types'

type Attempt = typeof creatorSpaceImportAttempts.$inferSelect
type ImportDeps = { download?: typeof downloadDriveMedia; upload?: typeof uploadImportedMedia; probe?: typeof probeStorageObject; identity?: typeof mediaObjectIdentity; storageReady?: () => boolean }
interface ImportInput {
  attemptId: string
  expectedRevision: number
  productIds: string[]
  picMemberId: string
  creationMethod: string
  tagIds?: string[]
  accountUsername?: string | null
  caption?: string | null
  /** Opening text of the link comment / second Threads post. */
  secondCaption?: string | null
  preparePublication?: boolean
}

async function resolveActiveAccountHandle(db: DbConnection, raw: string | null | undefined): Promise<string | null> {
  if (!raw || !raw.trim()) return null
  const normalized = normalizeUsername(raw)
  if (!normalized) return null
  const activeAccounts = await db.select({ username: accounts.username, groupName: accounts.groupName }).from(accounts).where(isNull(accounts.archivedAt))
  const found = activeAccounts.some((account) => accountIdentityKey(account) === normalized || normalizeUsername(account.username) === normalized)
  if (!found) throw new Error('Akun Konten tidak ditemukan atau sudah diarsipkan')
  return normalized
}

function attemptView(attempt: Attempt, revision: number, sourceRevisionId: string, submissionId: string): CreatorSpaceMediaStatus {
  const folderSnapshot = creatorSpaceSnapshotImport(attempt.snapshot)
  if (folderSnapshot) {
    if (folderSnapshot.revision !== revision || folderSnapshot.sourceRevisionId !== sourceRevisionId) return { status: 'stale', attemptId: attempt.id, error: 'Versi kiriman berubah. Periksa media sebelum melanjutkan.' }
    if (attempt.status === 'ready') {
      const cover = folderSnapshot.mediaSnapshot.media[0]
      const media: CreatorSpaceSnapshotReadyMedia[] = folderSnapshot.mediaSnapshot.media.map((item, index) => ({ name: item.name, kind: item.kind, url: `/api/creator-space/review/${encodeURIComponent(submissionId)}/media/${encodeURIComponent(sourceRevisionId)}/${index + 1}` }))
      return { status: 'ready', attemptId: attempt.id, kind: cover.kind, previewUrl: media[0].url, media }
    }
    if (attempt.status === 'importing' || attempt.status === 'unknown' || attempt.status === 'failed' || attempt.status === 'stale') return { status: attempt.status, attemptId: attempt.id, error: attempt.error ?? undefined, ...(attempt.progress ? { progress: attempt.progress } : {}) }
    return { status: 'unknown', attemptId: attempt.id, error: 'Status impor perlu diperiksa.' }
  }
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
  return attempt ? attemptView(attempt, row.revision, revision.id, id) : { status: 'idle' }
}

async function prepareCreatorSpaceSnapshotImport(db: DbConnection, id: string, expectedRevision: number, attemptId: string, snapshot: NonNullable<ReturnType<typeof creatorSpaceSnapshotImport>>, deps: ImportDeps): Promise<CreatorSpaceMediaStatus> {
  try {
    const identity = deps.identity ?? mediaObjectIdentity
    for (const item of snapshot.mediaSnapshot.media) {
      const [receipt] = await db.select().from(stagedMediaUploads).where(eq(stagedMediaUploads.key, item.key))
      const metadata = receipt?.metadata as Record<string, unknown> | undefined
      if (!receipt || receipt.ownerId !== `creator:${snapshot.creatorProfileId}` || receipt.operationId !== snapshot.sourceRevisionId || receipt.status !== 'ready' || metadata?.purpose !== 'creator-space-snapshot' || metadata.sourceUrl !== snapshot.mediaSnapshot.sourceUrl || !Object.entries(item).every(([key, value]) => metadata[key] === value)) throw new Error('Snapshot media tidak lagi cocok dengan receipt')
      const stored = await identity(item.key)
      if (!stored || stored.size !== item.size || stored.contentType !== item.mime) throw new Error('Identitas snapshot storage berubah')
    }
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
      const { row, revision } = await approvedSource(tx as DbConnection, id, expectedRevision)
      if (row.linkedContentId || row.creatorProfileId !== snapshot.creatorProfileId || row.revision !== snapshot.revision || revision?.id !== snapshot.sourceRevisionId || canonicalDriveSourceUrl(revision.driveUrl) !== snapshot.mediaSnapshot.sourceUrl || JSON.stringify(parseCreatorSpaceMediaSnapshot(revision.mediaSnapshot)) !== JSON.stringify(snapshot.sourceSnapshot ?? snapshot.mediaSnapshot)) return { stale: true as const }
      const updated = await tx.update(creatorSpaceImportAttempts).set({ status: 'ready', error: null, updatedAt: new Date().toISOString() }).where(and(eq(creatorSpaceImportAttempts.id, attemptId), eq(creatorSpaceImportAttempts.submissionId, id), eq(creatorSpaceImportAttempts.status, 'importing'))).returning()
      if (updated.length !== 1) throw new Error('Attempt import berubah')
      return { ready: true as const }
    })
    if ('stale' in result) {
      await db.update(creatorSpaceImportAttempts).set({ status: 'stale', updatedAt: new Date().toISOString() }).where(and(eq(creatorSpaceImportAttempts.id, attemptId), eq(creatorSpaceImportAttempts.status, 'importing')))
      return { status: 'stale', attemptId, error: 'Versi kiriman berubah. Periksa media sebelum melanjutkan.' }
    }
    const media: CreatorSpaceSnapshotReadyMedia[] = snapshot.mediaSnapshot.media.map((item, index) => ({ name: item.name, kind: item.kind, url: `/api/creator-space/review/${encodeURIComponent(id)}/media/${encodeURIComponent(snapshot.sourceRevisionId)}/${index + 1}` }))
    return { status: 'ready', attemptId, kind: media[0].kind, previewUrl: media[0].url, media }
  } catch {
    await db.update(creatorSpaceImportAttempts).set({ status: 'unknown', error: 'Snapshot belum dapat diverifikasi. Hubungi admin sebelum melanjutkan.', updatedAt: new Date().toISOString() }).where(and(eq(creatorSpaceImportAttempts.id, attemptId), eq(creatorSpaceImportAttempts.status, 'importing'))).catch(() => {})
    return { status: 'unknown', attemptId, error: 'Snapshot belum dapat diverifikasi. Hubungi admin sebelum melanjutkan.' }
  }
}

async function downloadCreatorSourceMedia(db: DbConnection, id: string, expectedRevision: number, attemptId: string, snapshot: NonNullable<ReturnType<typeof creatorSpaceSnapshotImport>>, deps: ImportDeps): Promise<CreatorSpaceMediaStatus> {
  let uploadStarted = false
  const copied: typeof snapshot.mediaSnapshot.media = []
  try {
    for (const source of snapshot.mediaSnapshot.media) {
      await db.update(creatorSpaceImportAttempts).set({ progress: { stage: 'downloading' } }).where(eq(creatorSpaceImportAttempts.id, attemptId))
      const media = await (deps.download ?? downloadDriveMedia)(`https://drive.google.com/file/d/${source.sourceFileId}/view`)
      try {
        if (media.kind !== source.kind) throw new Error('Jenis media Drive berubah; periksa versi kiriman')
        const item = { ...source, key: stagedObjectKey(attemptId, nanoid(), media.extension), kind: media.kind, mime: media.mime, extension: media.extension, size: media.size }
        await db.insert(stagedMediaUploads).values({ key: item.key, ownerId: `creator:${snapshot.creatorProfileId}`, operationId: snapshot.sourceRevisionId, status: 'uploading', metadata: { purpose: 'creator-space-snapshot', sourceUrl: snapshot.mediaSnapshot.sourceUrl, ...item } })
        uploadStarted = true
        try {
          await db.update(creatorSpaceImportAttempts).set({ progress: { stage: 'uploading' } }).where(eq(creatorSpaceImportAttempts.id, attemptId))
          await (deps.upload ?? uploadImportedMedia)(item.key, media.filename, item.mime, item.size)
          const object = await (deps.identity ?? mediaObjectIdentity)(item.key)
          if (!object || object.size !== item.size || object.contentType !== item.mime) throw new Error('Storage belum terkonfirmasi')
          await db.update(stagedMediaUploads).set({ status: 'ready' }).where(eq(stagedMediaUploads.key, item.key))
        } catch (error) {
          await db.update(stagedMediaUploads).set({ status: 'unknown' }).where(eq(stagedMediaUploads.key, item.key)).catch(() => {})
          throw error
        }
        copied.push(item)
      } finally { await Promise.resolve(media.cleanup()).catch(() => {}) }
    }
    const prepared = { ...snapshot, mediaSnapshot: { format: 'creator-space-media-v2' as const, sourceUrl: snapshot.mediaSnapshot.sourceUrl, media: copied } }
    await db.update(creatorSpaceImportAttempts).set({ snapshot: prepared, progress: { stage: 'confirming' } }).where(eq(creatorSpaceImportAttempts.id, attemptId))
    return await prepareCreatorSpaceSnapshotImport(db, id, expectedRevision, attemptId, prepared, deps)
  } catch (error) {
    const status = uploadStarted ? 'unknown' : 'failed'
    const safeValidationMessage =
      !uploadStarted &&
      error instanceof Error &&
      /^(?:Video harus|Pemeriksaan video|Media tidak didukung|Jenis media Drive|Isi file bukan media)/.test(error.message)
        ? error.message
        : null
    const message = status === 'unknown'
      ? 'Hasil upload belum pasti; jangan ulangi sebelum diperiksa.'
      : safeValidationMessage ?? 'Media Drive belum dapat diunduh; periksa akses file.'
    await db.update(creatorSpaceImportAttempts).set({ status, error: message }).where(eq(creatorSpaceImportAttempts.id, attemptId)).catch(() => {})
    return { status, attemptId, error: message }
  }
}

export async function stageCreatorSpaceMedia(db: DbConnection, id: string, expectedRevision: number, deps: ImportDeps = {}): Promise<CreatorSpaceMediaStatus> {
  if (!(deps.storageReady ?? r2Configured)()) throw new Error('Object storage belum dikonfigurasi')
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    const { row, revision } = await approvedSource(tx as DbConnection, id, expectedRevision)
    if (row.linkedContentId) return { view: { status: 'completed', contentId: row.linkedContentId } as CreatorSpaceMediaStatus }
    if (!revision) throw new Error('Versi approved tidak ditemukan')
    const [active] = await tx.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.submissionId, id), inArray(creatorSpaceImportAttempts.status, ['importing', 'unknown', 'ready', 'stale']))).orderBy(desc(creatorSpaceImportAttempts.createdAt)).limit(1)
    if (active) return { view: attemptView(active, row.revision, revision.id, id) }
    const attemptId = nanoid()
    const snapshot: StagedMediaSnapshot = { format: 'staged-media-v1', revision: row.revision, sourceRevisionId: revision.id, creatorId: row.creatorId }
    const folderSnapshot = parseCreatorSpaceMediaSnapshot(revision.mediaSnapshot)
    const importSnapshot = folderSnapshot ? { format: 'creator-space-snapshot-import-v1' as const, revision: row.revision, sourceRevisionId: revision.id, creatorProfileId: row.creatorProfileId, mediaSnapshot: folderSnapshot, ...(folderSnapshot.format === 'creator-space-links-v1' ? { sourceSnapshot: folderSnapshot } : {}) } : null
    await tx.insert(creatorSpaceImportAttempts).values({ id: attemptId, submissionId: id, status: 'importing', snapshot: importSnapshot ?? snapshot })
    return { attemptId, snapshot, importSnapshot, driveUrl: revision.driveUrl }
  })
  if ('view' in claim && claim.view) return claim.view
  if (!('attemptId' in claim) || !claim.attemptId || !claim.snapshot || !claim.driveUrl) throw new Error('Impor belum dapat dimulai')
  if ('importSnapshot' in claim && claim.importSnapshot) {
    if (claim.importSnapshot.sourceSnapshot) return downloadCreatorSourceMedia(db, id, expectedRevision, claim.attemptId, claim.importSnapshot, deps)
    return prepareCreatorSpaceSnapshotImport(db, id, expectedRevision, claim.attemptId, claim.importSnapshot, deps)
  }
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

export async function registerCreatorSpaceContent(db: DbConnection, submissionId: string, input: ImportInput, deps: { copy?: typeof copyMediaObject; identity?: typeof mediaObjectIdentity } = {}) {
  const tagIds = parseTagIds(input.tagIds ?? [])
  const method = parseCreationMethod(input.creationMethod)
  if (!method || !input.productIds.length || input.productIds.length > 30 || new Set(input.productIds).size !== input.productIds.length) throw new Error('Pilih metode creation dan produk yang valid')
  const source = await approvedSource(db, submissionId, input.expectedRevision)
  const [staged] = await db.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.id, input.attemptId), eq(creatorSpaceImportAttempts.submissionId, submissionId)))
  if (!staged) throw new Error('Upload tidak ditemukan untuk kiriman ini')
  if (source.row.linkedContentId && staged.contentId === source.row.linkedContentId && staged.status === 'completed') return { contentId: staged.contentId, alreadyRegistered: true }
  const folder = creatorSpaceSnapshotImport(staged.snapshot)
  const legacy = stagedMediaSnapshot(staged.snapshot)
  if (staged.status !== 'ready' || (folder ? folder.revision !== source.row.revision || folder.sourceRevisionId !== source.revision?.id || folder.creatorProfileId !== source.row.creatorProfileId : !staged.objectKey || !legacy?.media || legacy.revision !== source.row.revision || legacy.sourceRevisionId !== source.revision?.id)) throw new Error('Versi upload tidak cocok atau belum siap')
  if (folder && JSON.stringify(parseCreatorSpaceMediaSnapshot(source.revision?.mediaSnapshot)) !== JSON.stringify(folder.sourceSnapshot ?? folder.mediaSnapshot)) throw new Error('Snapshot versi upload berubah')
  const media = folder ? folder.mediaSnapshot.media.map(item => ({ sourceKey: item.key, kind: item.kind, extension: item.extension, mime: item.mime, size: item.size })) : [{ sourceKey: staged.objectKey!, kind: legacy!.media!.kind, extension: legacy!.media!.extension, mime: legacy!.media!.mime, size: legacy!.media!.size }]
  const jenis = deriveJenis(media)
  if (!jenis) throw new Error('Media upload tidak valid')
  const identity = deps.identity ?? mediaObjectIdentity
  if (folder) for (const item of folder.mediaSnapshot.media) {
    const [receipt] = await db.select().from(stagedMediaUploads).where(eq(stagedMediaUploads.key, item.key))
    const metadata = receipt?.metadata as Record<string, unknown> | undefined
    const object = await identity(item.key)
    if (!receipt || receipt.ownerId !== `creator:${folder.creatorProfileId}` || receipt.operationId !== folder.sourceRevisionId || receipt.status !== 'ready' || metadata?.purpose !== 'creator-space-snapshot' || metadata.sourceUrl !== folder.mediaSnapshot.sourceUrl || !Object.entries(item).every(([key, value]) => metadata[key] === value) || !object || object.size !== item.size || object.contentType !== item.mime) throw new Error('Snapshot media tidak lagi cocok dengan receipt')
  }
  await validateContentTags(db, tagIds)
  const [validatedPic] = await db.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId))
  const validatedProducts = await db.select().from(products).where(inArray(products.id, input.productIds))
  if (!validatedPic || validatedPic.type !== 'human' || validatedPic.status !== 'active' || validatedProducts.length !== input.productIds.length || validatedProducts.some((product) => product.brand.trim().toLowerCase() !== source.row.brand.toLowerCase())) throw new Error('PIC atau produk/brand tidak cocok')
  const normalizedAccountUsername = await resolveActiveAccountHandle(db, input.accountUsername)
  const explicitCaption = typeof input.caption === 'string' ? input.caption.trim() : ''
  const shouldPreparePublication = Boolean(normalizedAccountUsername || input.preparePublication || explicitCaption.length > 0)
  const fingerprintInput = {
    attemptId: input.attemptId,
    expectedRevision: input.expectedRevision,
    productIds: input.productIds,
    picMemberId: input.picMemberId,
    creationMethod: input.creationMethod,
    tagIds: input.tagIds,
    ...(normalizedAccountUsername ? { accountUsername: normalizedAccountUsername } : {}),
  }
  const fingerprint = JSON.stringify({ sourceRevisionId: source.revision!.id, keys: media.map(item => item.sourceKey), input: fingerprintInput })
  const operationId = folder ? `creator-${source.revision!.id}` : `drive-${input.attemptId}`
  const reservation = await reserveMediaRegistration(db, operationId, `submission:${submissionId}`, jenis, fingerprint, media.map(item => item.sourceKey))
  try {
    await promoteMediaRegistration(db, reservation.operation.id, reservation.operation.ownerId, deps)
    const txResult = await db.transaction(async (tx) => {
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
      const folderNow = creatorSpaceSnapshotImport(attempt.snapshot)
      const legacyNow = stagedMediaSnapshot(attempt.snapshot)
      if (attempt.status !== 'ready' || !revision || revision.id !== source.revision?.id) throw new Error('Versi upload tidak cocok atau belum siap')
      if (folder) {
        if (!folderNow || JSON.stringify(parseCreatorSpaceMediaSnapshot(revision.mediaSnapshot)) !== JSON.stringify(folderNow.sourceSnapshot ?? folderNow.mediaSnapshot) || folderNow.sourceRevisionId !== revision.id || folderNow.revision !== row.revision || folderNow.creatorProfileId !== row.creatorProfileId || JSON.stringify(folderNow.mediaSnapshot.media.map(item => item.key)) !== JSON.stringify(folder.mediaSnapshot.media.map(item => item.key))) throw new Error('Versi upload tidak cocok dengan kiriman')
        for (const item of folderNow.mediaSnapshot.media) {
          const [receipt] = await tx.select().from(stagedMediaUploads).where(eq(stagedMediaUploads.key, item.key))
          if (!receipt || receipt.ownerId !== `creator:${row.creatorProfileId}` || receipt.operationId !== revision.id || receipt.status !== 'ready') throw new Error('Receipt snapshot berubah')
        }
      } else if (!legacyNow?.media || !attempt.objectKey || !safeMediaObjectKey(attempt.objectKey) || !attempt.objectKey.endsWith(`.${legacyNow.media.extension}`) || legacyNow.revision !== row.revision || legacyNow.sourceRevisionId !== revision.id || legacyNow.creatorId !== row.creatorId) throw new Error('Klik Mulai Upload dan tunggu upload selesai sebelum Simpan Register')
      const [pic] = await tx.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId))
      const selected = await tx.select().from(products).where(inArray(products.id, input.productIds))
      if (!pic || pic.type !== 'human' || pic.status !== 'active' || selected.length !== input.productIds.length || selected.some((product) => product.brand.trim().toLowerCase() !== row.brand.toLowerCase())) throw new Error('PIC atau produk/brand tidak cocok')
      await validateContentTags(tx as DbConnection, tagIds)
      const id = reservation.operation.contentId, kind = jenis
      const finalKeys = reservation.snapshot.media.map(item => item.targetKey)
      await tx.insert(contents).values({
        id,
        creatorId: row.creatorId,
        filename: kind === 'reel' ? '' : finalKeys[0],
        videoFilename: kind === 'reel' ? finalKeys[0] : null,
        jenis: kind,
        contentCode: reservation.operation.contentCode,
        creationMethod: method,
        picMemberId: pic.id,
        picName: pic.name,
        ...(normalizedAccountUsername ? { accountUsername: normalizedAccountUsername } : {}),
      })
      if (finalKeys.length > 1) await tx.insert(contentSlides).values(finalKeys.slice(1).map((filename, index) => ({ id: nanoid(), contentId: id, filename, position: index + 2 })))
      await assignContentTags(tx as DbConnection, id, tagIds)
      const byId = new Map(selected.map((product) => [product.id, product]))
      await tx.insert(contentProducts).values(input.productIds.map((productId, index) => ({ id: nanoid(), contentId: id, ...productLinkRow(byId.get(productId)!, index + 1) })))
      await tx.update(creatorSpaceSubmissions).set({ linkedContentId: id, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceSubmissions.id, submissionId))
      await tx.update(creatorSpaceImportAttempts).set({ status: 'completed', contentId: id, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceImportAttempts.id, input.attemptId))
      await tx.update(mediaRegistrationOperations).set({ status: 'completed', updatedAt: new Date().toISOString() }).where(eq(mediaRegistrationOperations.id, reservation.operation.id))
      if (folder) await tx.update(stagedMediaUploads).set({ status: 'consumed', updatedAt: new Date().toISOString() }).where(and(eq(stagedMediaUploads.ownerId, `creator:${row.creatorProfileId}`), eq(stagedMediaUploads.operationId, revision.id)))
      return { contentId: id, alreadyRegistered: false }
    })

    if (!txResult.alreadyRegistered && shouldPreparePublication) {
      const draft = await getOrCreatePublication(db, txResult.contentId)
      const byId = new Map(validatedProducts.map((product) => [product.id, product]))
      const fallbackCaption = input.productIds.map((pid) => byId.get(pid)?.name).filter(Boolean).join(', ')
      const targetCaption = explicitCaption || (draft.caption.trim() || fallbackCaption)
      const secondCaption = input.secondCaption?.trim() ?? ''
      if (draft.lockedAt === null && ((targetCaption && targetCaption !== draft.caption) || secondCaption)) {
        await db
          .update(autoSchedulePublications)
          .set({ caption: targetCaption, ...(secondCaption ? { commentText: secondCaption } : {}), updatedAt: new Date().toISOString() })
          .where(eq(autoSchedulePublications.id, draft.id))
      }
      if (normalizedAccountUsername) {
        await buildQueueForContent(db, txResult.contentId)
      }
    }

    return {
      contentId: txResult.contentId,
      alreadyRegistered: txResult.alreadyRegistered,
      readyForSchedule: Boolean(normalizedAccountUsername),
    }
  } catch (error) {
    try {
      const [row] = await db.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, submissionId))
      const [attempt] = await db.select().from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.id, input.attemptId), eq(creatorSpaceImportAttempts.submissionId, submissionId)))
      if (row?.linkedContentId && attempt?.status === 'completed' && attempt.contentId === row.linkedContentId) return { contentId: row.linkedContentId, alreadyRegistered: true }
    } catch { /* Preserve the attempt and object when readback is unavailable. */ }
    throw error
  }
}
