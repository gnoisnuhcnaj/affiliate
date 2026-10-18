import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contentProducts, contents, creators, freelanceImportAttempts, freelanceSubmissionRevisions, freelanceSubmissions, products, teamMembers } from '@/db/schema'
import { downloadDriveMedia } from './drive-media-import'
import { deletePhoto, r2Configured, uploadImportedMedia } from './r2'
import { contentObjectKey, formatContentCode, parseCreationMethod, productLinkRow } from './photos'
import { validateCreatorAssignment } from './api-creators'
import { nextContentCodeNumber } from './api-library'

import { assignContentTags, parseTagIds, validateContentTags } from './api-tags'

interface ImportInput { expectedRevision: number; productIds: string[]; picMemberId: string; creationMethod: string; tagIds?: string[] }
export async function registerFreelanceContent(db: DbConnection, submissionId: string, input: ImportInput, deps: { download?: typeof downloadDriveMedia; upload?: typeof uploadImportedMedia; remove?: typeof deletePhoto; storageReady?: () => boolean } = {}) {
  if (!(deps.storageReady ?? r2Configured)()) throw new Error('Object storage belum dikonfigurasi')
  const tagIds = parseTagIds(input.tagIds ?? [])
  await validateContentTags(db, tagIds)
  const method = parseCreationMethod(input.creationMethod)
  if (!method || !input.productIds.length || input.productIds.length > 30 || new Set(input.productIds).size !== input.productIds.length) throw new Error('Pilih metode creation dan produk yang valid')
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
    const [row] = await tx.select().from(freelanceSubmissions).where(eq(freelanceSubmissions.id, submissionId)).limit(1)
    if (!row || row.status !== 'approved') throw new Error('Hanya kiriman Approve dapat diregistrasikan')
    if (row.linkedContentId) return { contentId: row.linkedContentId }
    if (row.revision !== input.expectedRevision) throw new Error('Kiriman sudah berubah')
    const [active] = await tx.select().from(freelanceImportAttempts).where(and(eq(freelanceImportAttempts.submissionId, submissionId), inArray(freelanceImportAttempts.status, ['importing', 'unknown']))).orderBy(desc(freelanceImportAttempts.createdAt)).limit(1)
    if (active) throw new Error('Impor sedang berjalan/belum pasti — jangan ulangi sebelum diperiksa')
    await validateCreatorAssignment(tx as DbConnection, row.creatorId)
    const [creator] = await tx.select().from(creators).where(eq(creators.id, row.creatorId)).limit(1)
    const [pic] = await tx.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId)).limit(1)
    const selected = await tx.select().from(products).where(inArray(products.id, input.productIds))
    if (!creator || creator.archivedAt || creator.employmentStatus !== 'freelance' || !pic || pic.type !== 'human' || pic.status !== 'active' || selected.length !== input.productIds.length || selected.some((product) => product.brand.trim().toLowerCase() !== row.brand.toLowerCase())) throw new Error('Creator, PIC, atau produk/brand tidak cocok')
    const [revision] = await tx.select().from(freelanceSubmissionRevisions).where(and(eq(freelanceSubmissionRevisions.submissionId, row.id), eq(freelanceSubmissionRevisions.sequence, row.latestSequence)))
    if (!revision) throw new Error('Versi approved tidak ditemukan')
    const id = nanoid()
    await tx.insert(freelanceImportAttempts).values({ id, submissionId, status: 'importing', snapshot: { revision: row.revision, sourceRevisionId: revision.id, creatorId: row.creatorId, ...input } })
    return { attemptId: id, row, revision, creator, pic }
  })
  if ('contentId' in claim) return { contentId: claim.contentId, alreadyRegistered: true }
  let media: Awaited<ReturnType<typeof downloadDriveMedia>> | undefined
  let key: string | undefined
  let commitStarted = false
  try {
    media = await (deps.download ?? downloadDriveMedia)(claim.revision.driveUrl)
    key = contentObjectKey(nanoid(), media.kind, media.extension)
    await db.update(freelanceImportAttempts).set({ objectKey: key }).where(eq(freelanceImportAttempts.id, claim.attemptId))
    await (deps.upload ?? uploadImportedMedia)(key, media.filename, media.mime, media.size)
    commitStarted = true
    const contentId = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelance:${submissionId}`}))`)
      await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
      await tx.execute(sql`select pg_advisory_xact_lock(74294)`)
      const [current] = await tx.select().from(freelanceSubmissions).where(eq(freelanceSubmissions.id, submissionId))
      if (current?.linkedContentId) return current.linkedContentId
      const [attempt] = await tx.select().from(freelanceImportAttempts).where(eq(freelanceImportAttempts.id, claim.attemptId))
      const [creator] = await tx.select().from(creators).where(eq(creators.id, claim.creator.id))
      const [pic] = await tx.select().from(teamMembers).where(eq(teamMembers.id, input.picMemberId))
      const selected = await tx.select().from(products).where(inArray(products.id, input.productIds))
      if (!current || current.status !== 'approved' || current.revision !== input.expectedRevision || attempt?.status !== 'importing' || creator?.archivedAt || creator?.employmentStatus !== 'freelance' || !pic || pic.type !== 'human' || pic.status !== 'active' || selected.length !== input.productIds.length || selected.some((product) => product.brand.trim().toLowerCase() !== current.brand.toLowerCase())) throw new Error('Data impor berubah — periksa ulang')
      await validateCreatorAssignment(tx as DbConnection, current.creatorId)
      const id = nanoid(), kind = media!.kind === 'video' ? 'reel' : 'single_photo'
      const number = await nextContentCodeNumber(tx as DbConnection)
      await tx.insert(contents).values({ id, creatorId: current.creatorId, filename: kind === 'reel' ? '' : key!, videoFilename: kind === 'reel' ? key! : null, jenis: kind, contentCode: formatContentCode(number, kind), creationMethod: method, picMemberId: pic.id, picName: pic.name })
      await assignContentTags(tx as DbConnection, id, tagIds)
      const byId = new Map(selected.map((product) => [product.id, product]))
      await tx.insert(contentProducts).values(input.productIds.map((productId, index) => ({ id: nanoid(), contentId: id, ...productLinkRow(byId.get(productId)!, index + 1) })))
      await tx.update(freelanceSubmissions).set({ linkedContentId: id, updatedAt: new Date().toISOString() }).where(eq(freelanceSubmissions.id, submissionId))
      await tx.update(freelanceImportAttempts).set({ status: 'completed', contentId: id, updatedAt: new Date().toISOString() }).where(eq(freelanceImportAttempts.id, claim.attemptId))
      return id
    })
    return { contentId, alreadyRegistered: false }
  } catch {
    // A lost commit response cannot authorize deleting media or creating another Content.
    let linked: string | null = null
    try { const [row] = await db.select().from(freelanceSubmissions).where(eq(freelanceSubmissions.id, submissionId)); linked = row?.linkedContentId ?? null } catch { /* Outcome remains unknown. */ }
    if (linked) return { contentId: linked, alreadyRegistered: true }
    if (!commitStarted && key) { try { await (deps.remove ?? deletePhoto)(key) } catch { /* Owned orphan retained for audit. */ } }
    const status = commitStarted ? 'unknown' : 'failed'
    await db.update(freelanceImportAttempts).set({ status, error: commitStarted ? 'Hasil commit belum dapat dipastikan; periksa sebelum retry' : 'Download/upload gagal; periksa akses publik, format, ukuran, dan koneksi', updatedAt: new Date().toISOString() }).where(eq(freelanceImportAttempts.id, claim.attemptId))
    throw new Error(commitStarted ? 'Hasil impor belum pasti — jangan ulangi; periksa catatan impor' : 'File tidak dapat diimpor; periksa akses Drive publik dan format media')
  } finally { try { await media?.cleanup() } catch { /* Temporary cleanup must not turn a committed import into a failure. */ } }
}
