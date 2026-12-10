import 'server-only'
import { discussionPrincipalKey, storedDiscussionKind } from './creator-space-storage'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { memberToView } from './api-team'
import { hasPagePermission } from './pages'
import { creators, creatorPortalProfiles, creatorSpaceReviewEvents, creatorSpaceSubmissionRevisions, creatorSpaceSubmissions, creatorSpaceDiscussionMessages, creatorSpaceDiscussionFollowers, creatorSpaceImportAttempts, stagedMediaUploads, teamMembers, products } from '@/db/schema'
import { discussionFollowers, ensureStaffFollower } from './discussion-followers'
import { businessDateToday, businessDayKey } from './day-window'
import { unreadDiscussionCounts, type DiscussionViewer, type UnreadDiscussion } from './discussion-unread'
import { canonicalDriveSourceUrl, driveFolderId } from './drive-folder'
import { storedFrameSnapshotKey, withFrameSnapshotKey } from './discussion-frame-snapshot'
import { claimDiscussionUploadedMedia } from './discussion-media-upload'
import { creatorSpaceMediaFormat, creatorSpaceMediaLinks, displayCreatorSpaceCode, formatSubmissionCode, parseCreatorSpaceMediaSnapshot, parseDiscussionFrameAttachment, type CreatorSpaceMediaSnapshot, type CreatorSpaceStatus, type CreatorSpaceSubmissionView, type DiscussionFrameAttachment } from './creator-space-types'

function completedDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value || value > businessDateToday()) throw new Error('Tanggal selesai harus tanggal valid, bukan masa depan')
  return value
}
export async function creatorSpaceBrands(db: DbConnection): Promise<string[]> {
  const rows = await db.select({ brand: products.brand }).from(products)
  const map = new Map<string, string>()
  for (const row of rows) { const brand = row.brand.trim(); if (brand && !map.has(brand.toLowerCase())) map.set(brand.toLowerCase(), brand) }
  return [...map.values()].sort((a, b) => a.localeCompare(b))
}

export const DRIVE_FILE_DUPLICATE_MESSAGE = 'Duplikat: file Google Drive ini sudah digunakan pada kiriman lain.'
export const DRIVE_FOLDER_DUPLICATE_MESSAGE = 'Duplikat: folder atau media Google Drive ini sudah digunakan pada kiriman lain.'

export class DuplicateDriveFileError extends Error {
  constructor() {
    super(DRIVE_FILE_DUPLICATE_MESSAGE)
    this.name = 'DuplicateDriveFileError'
  }
}

function canonicalSource(value: string): string | null {
  try { return canonicalDriveSourceUrl(value) } catch { return null }
}

export async function hasDuplicateDriveFile(db: DbConnection, driveUrl: string, excludingSubmissionId?: string, sourceFileIds: string[] = []): Promise<boolean> {
  const requestedSource = canonicalSource(driveUrl)
  if (!requestedSource) throw new Error('Link Google Drive tidak valid')
  const requestedFolder = Boolean(driveFolderId(driveUrl))
  const requestedFileId = !requestedFolder ? /^https:\/\/drive\.google\.com\/file\/d\/([^/]+)\/view$/.exec(requestedSource)?.[1] : undefined
  const ids = new Set([...sourceFileIds, ...(requestedFileId ? [requestedFileId] : [])])
  const revisions = await db.select({ submissionId: creatorSpaceSubmissionRevisions.submissionId, driveUrl: creatorSpaceSubmissionRevisions.driveUrl, mediaSnapshot: creatorSpaceSubmissionRevisions.mediaSnapshot }).from(creatorSpaceSubmissionRevisions)
  return revisions.some((revision) => {
    if (revision.submissionId === excludingSubmissionId) return false
    if (canonicalSource(revision.driveUrl) === requestedSource) return true
    const snapshot = parseCreatorSpaceMediaSnapshot(revision.mediaSnapshot)
    if (requestedFolder && snapshot && canonicalSource(snapshot.sourceUrl) === requestedSource) return true
    const legacyFileId = !driveFolderId(revision.driveUrl) ? /^https:\/\/drive\.google\.com\/file\/d\/([^/]+)\/view$/.exec(canonicalSource(revision.driveUrl) ?? '')?.[1] : undefined
    return (legacyFileId !== undefined && ids.has(legacyFileId)) || (ids.size > 0 && snapshot?.media.some((item) => ids.has(item.sourceFileId)) === true)
  })
}

async function bindSnapshotUploads(tx: DbConnection, ownerId: string, revisionId: string, snapshot: CreatorSpaceMediaSnapshot) {
  const claims = await Promise.all(snapshot.media.map(async (item) => {
    const [row] = await tx.select().from(stagedMediaUploads).where(eq(stagedMediaUploads.key, item.key))
    const metadata = row?.metadata as Record<string, unknown> | undefined
    const matched = row && row.ownerId === `creator:${ownerId}` && row.status === 'ready' && row.operationId === null && metadata?.purpose === 'creator-space-snapshot' && metadata.sourceUrl === snapshot.sourceUrl &&
      Object.entries(item).every(([key, value]) => metadata[key] === value)
    if (!matched) return []
    return tx.update(stagedMediaUploads).set({ operationId: revisionId, updatedAt: new Date().toISOString() }).where(and(eq(stagedMediaUploads.key, item.key), eq(stagedMediaUploads.ownerId, `creator:${ownerId}`), eq(stagedMediaUploads.status, 'ready'), sql`${stagedMediaUploads.operationId} IS NULL`)).returning()
  }))
  if (claims.some((claim) => claim.length !== 1)) throw new Error('Snapshot media belum siap atau sudah digunakan')
}

function validatedSnapshot(input: { driveUrl: string; mediaSnapshot?: CreatorSpaceMediaSnapshot }): CreatorSpaceMediaSnapshot | null {
  if (!input.mediaSnapshot) return null
  const snapshot = parseCreatorSpaceMediaSnapshot(input.mediaSnapshot)
  const sourceUrl = canonicalSource(input.driveUrl)
  const folderSource = Boolean(driveFolderId(input.driveUrl))
  const validSource = snapshot?.format === 'creator-space-media-v1'
    ? folderSource && canonicalSource(snapshot.sourceUrl) === sourceUrl
    : (snapshot?.format === 'creator-space-media-v2' || snapshot?.format === 'creator-space-links-v1')
      ? !folderSource && canonicalSource(snapshot.sourceUrl) === sourceUrl
      : false
  if (!snapshot || !sourceUrl || !validSource) throw new Error('Snapshot media tidak cocok dengan sumber Drive')
  return { ...snapshot, sourceUrl }
}

async function assertSourceIsUnique(tx: DbConnection, driveUrl: string, excludingSubmissionId?: string, snapshot?: CreatorSpaceMediaSnapshot) {
  const ids = snapshot?.media.map((item) => item.sourceFileId) ?? []
  if (await hasDuplicateDriveFile(tx, driveUrl, excludingSubmissionId, ids)) throw new DuplicateDriveFileError()
}

async function lockDriveFileIdentity(tx: DbConnection) {
  await tx.execute(sql`select pg_advisory_xact_lock(74296)`)
}

export async function createSubmission(db: DbConnection, ownerId: string, input: { title?: string; brand: string; completedOn?: string; driveUrl: string; mediaSnapshot?: CreatorSpaceMediaSnapshot }) {
  const providedTitle = input.title?.trim()
  if (input.title !== undefined && (!providedTitle || providedTitle.length > 200)) throw new Error('Judul wajib diisi, maksimal 200 karakter')
  const source = canonicalDriveSourceUrl(input.driveUrl), mediaSnapshot = validatedSnapshot(input), completedOn = input.completedOn === undefined ? null : completedDate(input.completedOn)
  if (driveFolderId(source) && !mediaSnapshot) throw new Error('Folder carousel memerlukan snapshot media tersimpan')
  if (!driveFolderId(source) && mediaSnapshot?.format === 'creator-space-media-v1') throw new Error('Snapshot media folder tidak cocok dengan sumber Drive')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelancer-profile:${ownerId}`}))`)
    await lockDriveFileIdentity(tx as DbConnection)
    await assertSourceIsUnique(tx as DbConnection, source, undefined, mediaSnapshot ?? undefined)
    const [profile] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, ownerId)).limit(1)
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Creator tidak aktif')
    const brands = await creatorSpaceBrands(tx as DbConnection)
    const brand = brands.find((value) => value.toLowerCase() === input.brand.trim().toLowerCase())
    if (!brand) throw new Error('Brand tidak terdaftar')
    const [numberedProfile] = await tx.update(creatorPortalProfiles).set({ submissionCounter: sql`${creatorPortalProfiles.submissionCounter} + 1` }).where(eq(creatorPortalProfiles.id, ownerId)).returning()
    const submissionNumber = numberedProfile.submissionCounter
    const submissionCode = formatSubmissionCode(numberedProfile.creatorNumber, submissionNumber)
    const title = providedTitle ?? submissionCode
    const id = nanoid(), revisionId = nanoid()
    const [row] = await tx.insert(creatorSpaceSubmissions).values({ id, submissionNumber, submissionCode, creatorProfileId: ownerId, creatorId: profile.creator.id, title, brand, completedOn }).returning()
    if (mediaSnapshot && mediaSnapshot.format !== 'creator-space-links-v1') await bindSnapshotUploads(tx as DbConnection, ownerId, revisionId, mediaSnapshot)
    await tx.insert(creatorSpaceSubmissionRevisions).values({ id: revisionId, submissionId: id, sequence: 1, driveUrl: source, mediaSnapshot: mediaSnapshot ?? null, title, brand, completedOn })
    await tx.insert(creatorSpaceDiscussionMessages).values({ id: nanoid(), submissionId: id, sourceRevisionId: revisionId, submissionEvent: 'submitted', authorKind: storedDiscussionKind('creator'), creatorProfileId: ownerId, authorKey: discussionPrincipalKey('creator', ownerId), authorName: profile.creator.name, requestId: `submission-event:${revisionId}`, body: 'Need Review\nKonten dikirim untuk direview.' })
    return row
  })
}
export async function reviseSubmission(db: DbConnection, id: string, ownerId: string, input: { expectedRevision: number; driveUrl: string; brand?: string; mode?: 'edit' | 'revise'; mediaSnapshot?: CreatorSpaceMediaSnapshot }) {
  const driveUrl = canonicalDriveSourceUrl(input.driveUrl), mediaSnapshot = validatedSnapshot(input)
  if (driveFolderId(driveUrl) && !mediaSnapshot) throw new Error('Folder carousel memerlukan snapshot media tersimpan')
  if (!driveFolderId(driveUrl) && mediaSnapshot?.format === 'creator-space-media-v1') throw new Error('Snapshot media folder tidak cocok dengan sumber Drive')
  if (input.mediaSnapshot && !mediaSnapshot) throw new Error('Snapshot media tidak valid')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    await lockDriveFileIdentity(tx as DbConnection)
    const [row] = await tx.select().from(creatorSpaceSubmissions).where(and(eq(creatorSpaceSubmissions.id, id), eq(creatorSpaceSubmissions.creatorProfileId, ownerId))).limit(1)
    if (!row) throw new Error('Kiriman tidak ditemukan')
    if (row.status === 'approved') throw new Error('Kiriman sudah Approve dan terkunci')
    if (row.revision !== input.expectedRevision) throw new Error('Kiriman sudah berubah — muat ulang')
    const [previous] = await tx.select().from(creatorSpaceSubmissionRevisions).where(and(eq(creatorSpaceSubmissionRevisions.submissionId, id), eq(creatorSpaceSubmissionRevisions.sequence, row.latestSequence)))
    if (input.mode !== 'edit' && previous) {
      const previousSnapshot = parseCreatorSpaceMediaSnapshot(previous.mediaSnapshot)
      const previousLinks = previousSnapshot ? creatorSpaceMediaLinks(previousSnapshot.media) : [canonicalDriveSourceUrl(previous.driveUrl)]
      const nextLinks = mediaSnapshot ? creatorSpaceMediaLinks(mediaSnapshot.media) : [driveUrl]
      if (JSON.stringify(previousLinks) === JSON.stringify(nextLinks)) throw new Error('Ganti minimal satu link slide dengan file revisi yang baru')
    }
    const requestedBrand = input.brand?.trim().toLowerCase()
    const brand = requestedBrand === undefined ? row.brand : (await creatorSpaceBrands(tx as DbConnection)).find(value => value.toLowerCase() === requestedBrand)
    if (!brand) throw new Error('Brand tidak terdaftar')
    await assertSourceIsUnique(tx as DbConnection, driveUrl, id, mediaSnapshot ?? undefined)
    const [profile] = await tx.select({ profile: creatorPortalProfiles, creator: creators }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, ownerId))
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Creator tidak aktif')
    if (input.mode === 'edit') {
      if (!previous) throw new Error('Versi terbaru tidak ditemukan')
      if (mediaSnapshot && mediaSnapshot.format !== 'creator-space-links-v1') await bindSnapshotUploads(tx as DbConnection, ownerId, previous.id, mediaSnapshot)
      await tx.update(creatorSpaceSubmissionRevisions).set({ driveUrl, mediaSnapshot: mediaSnapshot ?? null, brand }).where(eq(creatorSpaceSubmissionRevisions.id, previous.id))
      await tx.update(creatorSpaceSubmissions).set({ brand, revision: row.revision + 1, updatedAt: new Date().toISOString() }).where(eq(creatorSpaceSubmissions.id, id))
      return
    }
    const sequence = row.latestSequence + 1, revisionId = nanoid()
    if (mediaSnapshot && mediaSnapshot.format !== 'creator-space-links-v1') await bindSnapshotUploads(tx as DbConnection, ownerId, revisionId, mediaSnapshot)
    await tx.insert(creatorSpaceSubmissionRevisions).values({ id: revisionId, submissionId: id, sequence, driveUrl, mediaSnapshot: mediaSnapshot ?? null, title: row.title, brand, completedOn: row.completedOn })
    await tx.insert(creatorSpaceDiscussionMessages).values({ id: nanoid(), submissionId: id, sourceRevisionId: revisionId, submissionEvent: 'revised', authorKind: storedDiscussionKind('creator'), creatorProfileId: ownerId, authorKey: discussionPrincipalKey('creator', ownerId), authorName: profile.creator.name, requestId: `submission-event:${revisionId}`, body: 'Need Review\nVersi revisi dikirim untuk direview.' })
    await tx.update(creatorSpaceSubmissions).set({ brand, latestSequence: sequence, revision: row.revision + 1, status: 'need_review', updatedAt: new Date().toISOString() }).where(eq(creatorSpaceSubmissions.id, id))
  })
}
export async function reviewSubmission(db: DbConnection, id: string, input: { expectedRevision: number; decision: 'approved' | 'rejected'; reason: string; reviewerId: string | null; reviewerName: string; requestId?: string; attachment?: DiscussionFrameAttachment | null; snapshotKey?: string | null }): Promise<{ storedSnapshotKey: string | null }> {
  if (!['approved', 'rejected'].includes(input.decision)) throw new Error('Keputusan tidak valid')
  const reason = input.reason.trim()
  const attachment = input.attachment === undefined || input.attachment === null ? null : parseDiscussionFrameAttachment(input.attachment)
  if (input.attachment != null && !attachment) throw new Error('Lampiran frame tidak valid')
  if ((input.decision === 'rejected' && !reason && !attachment) || reason.length > 2000) throw new Error('Alasan Reject wajib diisi, maksimal 2000 karakter')
  if (input.requestId !== undefined && (!/^[A-Za-z0-9_-]{8,100}$/.test(input.requestId) || reason.length > 1980)) throw new Error('Request review tidak valid atau catatan melebihi 1980 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    let reviewerName = input.reviewerName
    if (input.requestId) {
      const [actor] = input.reviewerId ? await tx.select().from(teamMembers).where(eq(teamMembers.id, input.reviewerId)).limit(1) : []
      if (!actor || actor.type !== 'human' || actor.status !== 'active' || !hasPagePermission(memberToView(actor), '/creator-space', 'edit')) throw new Error('Login staff admin/editor aktif diperlukan')
      reviewerName = actor.name
      const [previous] = await tx.select().from(creatorSpaceDiscussionMessages).where(and(eq(creatorSpaceDiscussionMessages.submissionId, id), eq(creatorSpaceDiscussionMessages.authorKey, `staff:${actor.id}`), eq(creatorSpaceDiscussionMessages.requestId, input.requestId))).limit(1)
      if (previous) {
        const [event] = previous.reviewEventId ? await tx.select().from(creatorSpaceReviewEvents).where(eq(creatorSpaceReviewEvents.id, previous.reviewEventId)).limit(1) : []
        if (!event || event.expectedRevision !== input.expectedRevision || event.decision !== input.decision || (event.reason ?? '') !== reason || JSON.stringify(parseDiscussionFrameAttachment(previous.attachment)) !== JSON.stringify(attachment)) throw new Error('Request review sudah dipakai')
        return { storedSnapshotKey: storedFrameSnapshotKey(previous.attachment) }
      }
    }
    const [row] = await tx.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, id)).limit(1)
    if (!row || row.revision !== input.expectedRevision || row.status !== 'need_review') throw new Error('Kiriman sudah berubah atau sudah direview')
    const [revision] = await tx.select().from(creatorSpaceSubmissionRevisions).where(and(eq(creatorSpaceSubmissionRevisions.submissionId, id), eq(creatorSpaceSubmissionRevisions.sequence, row.latestSequence)))
    if (!revision) throw new Error('Versi kiriman tidak ditemukan')
    if (attachment?.uploadedMediaKey && (!input.requestId || !input.reviewerId)) {
      throw new Error('Lampiran media memerlukan sesi chat reviewer')
    }
    if (input.reviewerId) await ensureStaffFollower(tx, id, input.reviewerId)
    const eventId = nanoid(), messageId = nanoid(), occurredAt = new Date().toISOString()
    if (input.requestId && input.reviewerId) {
      await claimDiscussionUploadedMedia(tx, { attachment, submissionId: id, authorKey: `staff:${input.reviewerId}`, operationId: messageId })
    }
    const storedAttachment = withFrameSnapshotKey(attachment, input.snapshotKey)
    await tx.insert(creatorSpaceReviewEvents).values({ id: eventId, submissionId: id, revisionId: revision.id, decision: input.decision, reason: reason || null, reviewerId: input.reviewerId, reviewerName, occurredAt, expectedRevision: input.expectedRevision })
    if (input.requestId && input.reviewerId) await tx.insert(creatorSpaceDiscussionMessages).values({ id: messageId, submissionId: id, sourceRevisionId: revision.id, reviewEventId: eventId, authorKind: 'staff', staffId: input.reviewerId, authorKey: `staff:${input.reviewerId}`, authorName: reviewerName, requestId: input.requestId, body: `${input.decision === 'approved' ? 'Approve' : 'Need Revise'}${reason ? `\n${reason}` : ''}`, attachment: storedAttachment, createdAt: occurredAt })
    await tx.update(creatorSpaceSubmissions).set({ status: input.decision, completedOn: input.decision === 'approved' ? businessDayKey(occurredAt) : null, revision: row.revision + 1, updatedAt: occurredAt }).where(eq(creatorSpaceSubmissions.id, id))
    return { storedSnapshotKey: input.requestId && input.reviewerId ? storedFrameSnapshotKey(storedAttachment) : null }
  })
}
export async function listSubmissions(db: DbConnection, input: { ownerId?: string; limit?: number; offset?: number; viewer?: DiscussionViewer } = {}): Promise<CreatorSpaceSubmissionView[]> {
  const rows = await db.select({ submission: creatorSpaceSubmissions, name: creators.name, driveUrl: creatorSpaceSubmissionRevisions.driveUrl, mediaSnapshot: creatorSpaceSubmissionRevisions.mediaSnapshot }).from(creatorSpaceSubmissions).innerJoin(creators, eq(creators.id, creatorSpaceSubmissions.creatorId)).innerJoin(creatorSpaceSubmissionRevisions, and(eq(creatorSpaceSubmissionRevisions.submissionId, creatorSpaceSubmissions.id), eq(creatorSpaceSubmissionRevisions.sequence, creatorSpaceSubmissions.latestSequence))).where(input.ownerId ? eq(creatorSpaceSubmissions.creatorProfileId, input.ownerId) : undefined).orderBy(desc(creatorSpaceSubmissions.updatedAt)).limit(Math.max(1, Math.min(input.limit ?? 100, 100))).offset(Math.max(0, input.offset ?? 0))
  const approvedIds = rows.filter((row) => row.submission.status === 'approved').map((row) => row.submission.id)
  const [unread, followers, approvalEvents] = await Promise.all([
    input.viewer ? unreadDiscussionCounts(db, rows.map((row) => row.submission.id), input.viewer) : Promise.resolve(new Map<string, UnreadDiscussion>()),
    discussionFollowers(db, rows.map((row) => row.submission.id)),
    approvedIds.length > 0
      ? db.select({ submissionId: creatorSpaceReviewEvents.submissionId, occurredAt: creatorSpaceReviewEvents.occurredAt }).from(creatorSpaceReviewEvents).where(and(inArray(creatorSpaceReviewEvents.submissionId, approvedIds), eq(creatorSpaceReviewEvents.decision, 'approved'))).orderBy(desc(creatorSpaceReviewEvents.occurredAt))
      : Promise.resolve([]),
  ])
  const approvedDateById = new Map<string, string>()
  for (const event of approvalEvents) {
    if (!approvedDateById.has(event.submissionId)) {
      approvedDateById.set(event.submissionId, businessDayKey(event.occurredAt))
    }
  }
  return rows.map((row) => {
    const snapshot = parseCreatorSpaceMediaSnapshot(row.mediaSnapshot)
    const mediaFormat = snapshot ? creatorSpaceMediaFormat(snapshot.media) : null
    const completedOn = row.submission.status === 'approved'
      ? (approvedDateById.get(row.submission.id) ?? row.submission.completedOn ?? businessDayKey(row.submission.updatedAt))
      : null
    return { ...row.submission, completedOn, submissionCode: displayCreatorSpaceCode(row.submission.submissionCode), followers: followers.get(row.submission.id) ?? [], status: row.submission.status as CreatorSpaceStatus, creatorName: row.name, driveUrl: row.driveUrl, ...(snapshot && mediaFormat ? { mediaLinks: creatorSpaceMediaLinks(snapshot.media), mediaFormat } : {}), ...(input.viewer ? unread.get(row.submission.id) ?? { unreadDiscussionCount: 0, firstUnreadRevisionId: null, unreadDiscussionAuthors: [] } : {}) }
  })
}
export async function submissionHistory(db: DbConnection, id: string, ownerId?: string) {
  const [submission] = await db.select().from(creatorSpaceSubmissions).where(and(eq(creatorSpaceSubmissions.id, id), ...(ownerId ? [eq(creatorSpaceSubmissions.creatorProfileId, ownerId)] : []))).limit(1)
  if (!submission) throw new Error('Kiriman tidak ditemukan')
  const revisions = await db.select().from(creatorSpaceSubmissionRevisions).where(eq(creatorSpaceSubmissionRevisions.submissionId, id)).orderBy(asc(creatorSpaceSubmissionRevisions.sequence))
  const reviews = await db.select({ messageId: creatorSpaceDiscussionMessages.id, id: creatorSpaceReviewEvents.id, revisionId: creatorSpaceReviewEvents.revisionId, decision: creatorSpaceReviewEvents.decision, reason: creatorSpaceReviewEvents.reason, reviewerName: creatorSpaceReviewEvents.reviewerName, occurredAt: creatorSpaceReviewEvents.occurredAt }).from(creatorSpaceReviewEvents).leftJoin(creatorSpaceDiscussionMessages, eq(creatorSpaceDiscussionMessages.reviewEventId, creatorSpaceReviewEvents.id)).where(eq(creatorSpaceReviewEvents.submissionId, id)).orderBy(asc(creatorSpaceReviewEvents.occurredAt))
  const subscriptions = await db.select({ staffId: creatorSpaceDiscussionFollowers.staffId, name: teamMembers.name, occurredAt: creatorSpaceDiscussionFollowers.createdAt }).from(creatorSpaceDiscussionFollowers).innerJoin(teamMembers, eq(teamMembers.id, creatorSpaceDiscussionFollowers.staffId)).where(eq(creatorSpaceDiscussionFollowers.submissionId, id)).orderBy(asc(creatorSpaceDiscussionFollowers.createdAt))
  const library = submission.linkedContentId ? await db.select({ contentId: creatorSpaceImportAttempts.contentId, occurredAt: creatorSpaceImportAttempts.updatedAt }).from(creatorSpaceImportAttempts).where(and(eq(creatorSpaceImportAttempts.submissionId, id), eq(creatorSpaceImportAttempts.contentId, submission.linkedContentId), eq(creatorSpaceImportAttempts.status, 'completed'))).orderBy(asc(creatorSpaceImportAttempts.updatedAt)).limit(1) : []
  const latestApproved = [...reviews].reverse().find((review) => review.decision === 'approved')
  const completedOn = submission.status === 'approved'
    ? (latestApproved ? businessDayKey(latestApproved.occurredAt) : (submission.completedOn ?? businessDayKey(submission.updatedAt)))
    : null
  return { submission: { ...submission, completedOn, submissionCode: displayCreatorSpaceCode(submission.submissionCode) }, revisions, reviews, subscriptions, library }
}
