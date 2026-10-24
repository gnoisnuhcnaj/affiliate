import 'server-only'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { creators, freelancerProfiles, freelanceReviewEvents, freelanceSubmissionRevisions, freelanceSubmissions, freelanceDiscussionMessages, teamMembers, products } from '@/db/schema'
import { discussionFollowers, ensureStaffFollower } from './discussion-followers'
import { businessDateToday } from './day-window'
import { unreadDiscussionCounts, type DiscussionViewer, type UnreadDiscussion } from './discussion-unread'
import { canonicalDriveFileUrl, formatSubmissionCode, type FreelanceStatus, type FreelanceSubmissionView } from './freelance-types'

function completedDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value || value > businessDateToday()) throw new Error('Tanggal selesai harus tanggal valid, bukan masa depan')
  return value
}
export async function freelancerBrands(db: DbConnection): Promise<string[]> {
  const rows = await db.select({ brand: products.brand }).from(products)
  const map = new Map<string, string>()
  for (const row of rows) { const brand = row.brand.trim(); if (brand && !map.has(brand.toLowerCase())) map.set(brand.toLowerCase(), brand) }
  return [...map.values()].sort((a, b) => a.localeCompare(b))
}
export async function createSubmission(db: DbConnection, ownerId: string, input: { title?: string; brand: string; completedOn?: string; driveUrl: string }) {
  const providedTitle = input.title?.trim()
  if (input.title !== undefined && (!providedTitle || providedTitle.length > 200)) throw new Error('Judul wajib diisi, maksimal 200 karakter')
  const driveUrl = canonicalDriveFileUrl(input.driveUrl), completedOn = input.completedOn === undefined ? null : completedDate(input.completedOn)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelancer-profile:${ownerId}`}))`)
    const [profile] = await tx.select({ profile: freelancerProfiles, creator: creators }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, ownerId)).limit(1)
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Creator tidak aktif')
    const brands = await freelancerBrands(tx as DbConnection)
    const brand = brands.find((value) => value.toLowerCase() === input.brand.trim().toLowerCase())
    if (!brand) throw new Error('Brand tidak terdaftar')
    const [numberedProfile] = await tx.update(freelancerProfiles).set({ submissionCounter: sql`${freelancerProfiles.submissionCounter} + 1` }).where(eq(freelancerProfiles.id, ownerId)).returning()
    const submissionNumber = numberedProfile.submissionCounter
    const submissionCode = formatSubmissionCode(numberedProfile.freelancerNumber, submissionNumber)
    const title = providedTitle ?? submissionCode
    const id = nanoid()
    const [row] = await tx.insert(freelanceSubmissions).values({ id, submissionNumber, submissionCode, freelancerProfileId: ownerId, creatorId: profile.creator.id, title, brand, completedOn }).returning()
    const revisionId = nanoid()
    await tx.insert(freelanceSubmissionRevisions).values({ id: revisionId, submissionId: id, sequence: 1, driveUrl, title, brand, completedOn })
    await tx.insert(freelanceDiscussionMessages).values({ id: nanoid(), submissionId: id, sourceRevisionId: revisionId, submissionEvent: 'submitted', authorKind: 'freelancer', freelancerId: ownerId, authorKey: `freelancer:${ownerId}`, authorName: profile.creator.name, requestId: `submission-event:${revisionId}`, body: 'Need Review\nKonten dikirim untuk direview.' })
    return row
  })
}
export async function reviseSubmission(db: DbConnection, id: string, ownerId: string, input: { expectedRevision: number; driveUrl: string }) {
  const driveUrl = canonicalDriveFileUrl(input.driveUrl)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    const [row] = await tx.select().from(freelanceSubmissions).where(and(eq(freelanceSubmissions.id, id), eq(freelanceSubmissions.freelancerProfileId, ownerId))).limit(1)
    if (!row) throw new Error('Kiriman tidak ditemukan')
    if (row.status === 'approved') throw new Error('Kiriman sudah Approve dan terkunci')
    if (row.revision !== input.expectedRevision) throw new Error('Kiriman sudah berubah — muat ulang')
    const [previous] = await tx.select().from(freelanceSubmissionRevisions).where(and(eq(freelanceSubmissionRevisions.submissionId, id), eq(freelanceSubmissionRevisions.sequence, row.latestSequence)))
    if (previous?.driveUrl === driveUrl) throw new Error('Gunakan link file revisi yang baru')
    const [profile] = await tx.select({ profile: freelancerProfiles, creator: creators }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, ownerId))
    if (!profile || profile.profile.archivedAt || profile.creator.archivedAt || profile.creator.employmentStatus !== 'freelance') throw new Error('Creator tidak aktif')
    const sequence = row.latestSequence + 1, revisionId = nanoid()
    await tx.insert(freelanceSubmissionRevisions).values({ id: revisionId, submissionId: id, sequence, driveUrl, title: row.title, brand: row.brand, completedOn: row.completedOn })
    await tx.insert(freelanceDiscussionMessages).values({ id: nanoid(), submissionId: id, sourceRevisionId: revisionId, submissionEvent: 'revised', authorKind: 'freelancer', freelancerId: ownerId, authorKey: `freelancer:${ownerId}`, authorName: profile.creator.name, requestId: `submission-event:${revisionId}`, body: 'Need Review\nVersi revisi dikirim untuk direview.' })
    await tx.update(freelanceSubmissions).set({ latestSequence: sequence, revision: row.revision + 1, status: 'need_review', updatedAt: new Date().toISOString() }).where(eq(freelanceSubmissions.id, id))
  })
}
export async function reviewSubmission(db: DbConnection, id: string, input: { expectedRevision: number; decision: 'approved' | 'rejected'; reason: string; reviewerId: string | null; reviewerName: string; requestId?: string }) {
  if (!['approved', 'rejected'].includes(input.decision)) throw new Error('Keputusan tidak valid')
  const reason = input.reason.trim()
  if ((input.decision === 'rejected' && !reason) || reason.length > 2000) throw new Error('Alasan Reject wajib diisi, maksimal 2000 karakter')
  if (input.requestId !== undefined && (!/^[A-Za-z0-9_-]{8,100}$/.test(input.requestId) || reason.length > 1980)) throw new Error('Request review tidak valid atau catatan melebihi 1980 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${id}`}))`)
    let reviewerName = input.reviewerName
    if (input.requestId) {
      const [actor] = input.reviewerId ? await tx.select().from(teamMembers).where(eq(teamMembers.id, input.reviewerId)).limit(1) : []
      if (!actor || actor.type !== 'human' || actor.status !== 'active' || !['admin', 'editor'].includes(actor.role)) throw new Error('Login staff admin/editor aktif diperlukan')
      reviewerName = actor.name
      const [previous] = await tx.select().from(freelanceDiscussionMessages).where(and(eq(freelanceDiscussionMessages.submissionId, id), eq(freelanceDiscussionMessages.authorKey, `staff:${actor.id}`), eq(freelanceDiscussionMessages.requestId, input.requestId))).limit(1)
      if (previous) {
        const [event] = previous.reviewEventId ? await tx.select().from(freelanceReviewEvents).where(eq(freelanceReviewEvents.id, previous.reviewEventId)).limit(1) : []
        if (!event || event.expectedRevision !== input.expectedRevision || event.decision !== input.decision || (event.reason ?? '') !== reason) throw new Error('Request review sudah dipakai')
        return
      }
    }
    const [row] = await tx.select().from(freelanceSubmissions).where(eq(freelanceSubmissions.id, id)).limit(1)
    if (!row || row.revision !== input.expectedRevision || row.status !== 'need_review') throw new Error('Kiriman sudah berubah atau sudah direview')
    const [revision] = await tx.select().from(freelanceSubmissionRevisions).where(and(eq(freelanceSubmissionRevisions.submissionId, id), eq(freelanceSubmissionRevisions.sequence, row.latestSequence)))
    if (!revision) throw new Error('Versi kiriman tidak ditemukan')
    if (input.reviewerId) await ensureStaffFollower(tx, id, input.reviewerId)
    const eventId = nanoid(), occurredAt = new Date().toISOString()
    await tx.insert(freelanceReviewEvents).values({ id: eventId, submissionId: id, revisionId: revision.id, decision: input.decision, reason: reason || null, reviewerId: input.reviewerId, reviewerName, occurredAt, expectedRevision: input.expectedRevision })
    if (input.requestId && input.reviewerId) await tx.insert(freelanceDiscussionMessages).values({ id: nanoid(), submissionId: id, sourceRevisionId: revision.id, reviewEventId: eventId, authorKind: 'staff', staffId: input.reviewerId, authorKey: `staff:${input.reviewerId}`, authorName: reviewerName, requestId: input.requestId, body: `${input.decision === 'approved' ? 'Approve' : 'Need Revise'}${reason ? `\n${reason}` : ''}`, createdAt: occurredAt })
    await tx.update(freelanceSubmissions).set({ status: input.decision, revision: row.revision + 1, updatedAt: new Date().toISOString() }).where(eq(freelanceSubmissions.id, id))
  })
}
export async function listSubmissions(db: DbConnection, input: { ownerId?: string; limit?: number; offset?: number; viewer?: DiscussionViewer } = {}): Promise<FreelanceSubmissionView[]> {
  const rows = await db.select({ submission: freelanceSubmissions, name: creators.name, driveUrl: freelanceSubmissionRevisions.driveUrl }).from(freelanceSubmissions).innerJoin(creators, eq(creators.id, freelanceSubmissions.creatorId)).innerJoin(freelanceSubmissionRevisions, and(eq(freelanceSubmissionRevisions.submissionId, freelanceSubmissions.id), eq(freelanceSubmissionRevisions.sequence, freelanceSubmissions.latestSequence))).where(input.ownerId ? eq(freelanceSubmissions.freelancerProfileId, input.ownerId) : undefined).orderBy(desc(freelanceSubmissions.updatedAt)).limit(Math.max(1, Math.min(input.limit ?? 100, 100))).offset(Math.max(0, input.offset ?? 0))
  const unread = input.viewer ? await unreadDiscussionCounts(db, rows.map((row) => row.submission.id), input.viewer) : new Map<string, UnreadDiscussion>()
  const followers = await discussionFollowers(db, rows.map(row => row.submission.id))
  return rows.map((row) => ({ ...row.submission, followers: followers.get(row.submission.id) ?? [], status: row.submission.status as FreelanceStatus, freelancerName: row.name, driveUrl: row.driveUrl, ...(input.viewer ? unread.get(row.submission.id) ?? { unreadDiscussionCount: 0, firstUnreadRevisionId: null } : {}) }))
}
export async function submissionHistory(db: DbConnection, id: string, ownerId?: string) {
  const [submission] = await db.select().from(freelanceSubmissions).where(and(eq(freelanceSubmissions.id, id), ...(ownerId ? [eq(freelanceSubmissions.freelancerProfileId, ownerId)] : []))).limit(1)
  if (!submission) throw new Error('Kiriman tidak ditemukan')
  const revisions = await db.select().from(freelanceSubmissionRevisions).where(eq(freelanceSubmissionRevisions.submissionId, id)).orderBy(asc(freelanceSubmissionRevisions.sequence))
  const reviews = await db.select({ messageId: freelanceDiscussionMessages.id, id: freelanceReviewEvents.id, revisionId: freelanceReviewEvents.revisionId, decision: freelanceReviewEvents.decision, reason: freelanceReviewEvents.reason, reviewerName: freelanceReviewEvents.reviewerName, occurredAt: freelanceReviewEvents.occurredAt }).from(freelanceReviewEvents).leftJoin(freelanceDiscussionMessages, eq(freelanceDiscussionMessages.reviewEventId, freelanceReviewEvents.id)).where(eq(freelanceReviewEvents.submissionId, id)).orderBy(asc(freelanceReviewEvents.occurredAt))
  return { submission, revisions, reviews }
}
