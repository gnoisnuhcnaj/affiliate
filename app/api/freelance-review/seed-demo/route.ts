import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { creators, creatorPortalProfiles, creatorSpaceSubmissions, creatorSpaceSubmissionRevisions, creatorSpaceReviewEvents, products, teamMembers, creatorSpaceDiscussionMessages } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { hashPassword } from '@/lib/staff-auth'
import { businessDateToday } from '@/lib/day-window'
import { canonicalDriveFileUrl, formatSubmissionCode } from '@/lib/creator-space-types'
import { reviseSubmission } from '@/lib/creator-space-submissions'

/** Local-only, idempotent fixtures; never opens a second PGlite process. */
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development' || process.env.DATABASE_URL?.trim() || !['localhost', '127.0.0.1'].includes(new URL(request.url).hostname)) return NextResponse.json({ error: 'Local development only' }, { status: 403 })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  let previewDriveUrl: string | null = null
  let seedChat = false
  try {
    const input: { previewDriveUrl?: unknown; seedChat?: unknown } = await request.json().catch(() => ({}))
    seedChat = input.seedChat === true
    if (input.previewDriveUrl !== undefined) previewDriveUrl = canonicalDriveFileUrl(input.previewDriveUrl)
  } catch { return NextResponse.json({ error: 'Link file Drive tidak valid' }, { status: 400 }) }
  const db = await getDbOrThrow()
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74295)`)
    const [product] = await tx.select({ brand: products.brand }).from(products).limit(1)
    if (!product) throw new Error('Daftarkan produk/brand lokal dahulu')
    const creatorId = 'dummy-freelance-creator', profileId = 'dummy-freelance-profile'
    await tx.insert(creators).values({ id: creatorId, name: '🧪 Dummy Freelancer', nameKey: '🧪 dummy freelancer', employmentStatus: 'freelance', dateJoin: businessDateToday() }).onConflictDoNothing()
    // Random, undisclosed password: these fixtures do not introduce a known login.
    await tx.insert(creatorPortalProfiles).values({ id: profileId, creatorId, username: 'dummy.freelance', passwordHash: hashPassword(randomBytes(32).toString('hex')) }).onConflictDoNothing()
    const labels = ['Video produk — menunggu review', 'Foto campaign — approved', 'Video unboxing — perlu revisi', 'Foto detail — revisi dikirim', 'Video promo — approved']
    const statuses = ['need_review', 'approved', 'rejected', 'need_review', 'approved']
    let added = 0
    for (let i = 0; i < 5; i++) {
      const id = `dummy-freelance-submission-${i + 1}`
      const [existing] = await tx.select({ id: creatorSpaceSubmissions.id }).from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, id))
      if (existing) continue
      const revised = i === 3
      const at = new Date(Date.now() - (5 - i) * 86_400_000).toISOString()
      const title = `🧪 ${labels[i]}`
      const [profile] = await tx.update(creatorPortalProfiles).set({ submissionCounter: sql`${creatorPortalProfiles.submissionCounter} + 1` }).where(eq(creatorPortalProfiles.id, profileId)).returning()
      await tx.insert(creatorSpaceSubmissions).values({ id, submissionNumber: profile.submissionCounter, submissionCode: formatSubmissionCode(profile.freelancerNumber, profile.submissionCounter), freelancerProfileId: profileId, creatorId, title, brand: product.brand, completedOn: at.slice(0, 10), status: statuses[i], revision: revised ? 3 : statuses[i] === 'need_review' ? 1 : 2, latestSequence: revised ? 2 : 1, createdAt: at, updatedAt: new Date(Date.parse(at) + 3600_000).toISOString() })
      const revisionId = `${id}-v1`
      await tx.insert(creatorSpaceSubmissionRevisions).values({ id: revisionId, submissionId: id, sequence: 1, driveUrl: `https://drive.google.com/file/d/DUMMY_NOT_REAL_FILE_00${i + 1}/view`, title, brand: product.brand, completedOn: at.slice(0, 10), submittedAt: at })
      if (statuses[i] !== 'need_review' || revised) await tx.insert(creatorSpaceReviewEvents).values({ id: `${id}-review`, submissionId: id, revisionId, decision: revised ? 'rejected' : statuses[i], reason: revised || statuses[i] === 'rejected' ? '🧪 Perbaiki warna dan transisi, lalu kirim link revisi.' : null, reviewerId: null, reviewerName: '🧪 Dummy Reviewer', occurredAt: new Date(Date.parse(at) + 1800_000).toISOString() })
      if (revised) await tx.insert(creatorSpaceSubmissionRevisions).values({ id: `${id}-v2`, submissionId: id, sequence: 2, driveUrl: `https://drive.google.com/file/d/DUMMY_NOT_REAL_FILE_00${i + 1}_V2/view`, title, brand: product.brand, completedOn: at.slice(0, 10), submittedAt: new Date(Date.parse(at) + 3600_000).toISOString() })
      added++
    }
    return { added, totalFixtures: 5, placeholderDriveLinks: true }
  })
  if (previewDriveUrl) {
    const id = 'dummy-freelance-submission-1'
    const [row] = await db.select().from(creatorSpaceSubmissions).where(eq(creatorSpaceSubmissions.id, id))
    const [current] = await db.select().from(creatorSpaceSubmissionRevisions).where(sql`${creatorSpaceSubmissionRevisions.submissionId} = ${id} AND ${creatorSpaceSubmissionRevisions.sequence} = ${row.latestSequence}`)
    if (current?.driveUrl !== previewDriveUrl) await reviseSubmission(db, id, 'dummy-freelance-profile', { expectedRevision: row.revision, driveUrl: previewDriveUrl })
  }
  let chatAdded = 0
  if (seedChat) {
    const columns = await db.execute(sql`select column_name from information_schema.columns where table_name = 'freelance_discussion_messages' and column_name = 'reply_to_message_id'`)
    if (!columns.rows.length) return NextResponse.json({ error: 'Restart pnpm dev secara graceful untuk menjalankan migration 0050, lalu ulangi seed chat.' }, { status: 409 })
    chatAdded = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(74295)`)
      // A fixture identity with no login; never impersonate a real staff member.
      const staffId = 'dummy-freelance-reviewer'
      await tx.insert(teamMembers).values({ id: staffId, name: '🧪 Dummy Reviewer', type: 'human', status: 'inactive', role: 'viewer', notes: 'Local-only chat fixtures; no login' }).onConflictDoNothing()
      const submissionId = 'dummy-freelance-submission-1'
      const revisions = await tx.select().from(creatorSpaceSubmissionRevisions).where(eq(creatorSpaceSubmissionRevisions.submissionId, submissionId))
      const scenarios: { staff: boolean; body: string; reply?: number }[] = [
        { staff: false, body: '🧪 Halo, draft pertama sudah saya kirim. Boleh cek warna produknya?' },
        { staff: true, body: '🧪 Warna masih terlalu hangat. Tolong sesuaikan dengan foto referensi.', reply: 0 },
        { staff: false, body: '🧪 Siap.' },
        { staff: false, body: '🧪 Untuk transisi awal, saya siapkan dua pilihan: cut langsung atau dissolve pelan. Saya lebih pilih cut supaya opening tidak terasa lambat.' },
        { staff: true, body: '🧪 Pakai cut langsung ya. Hook tiga detik pertama harus jelas.', reply: 3 },
        { staff: true, body: '🧪 Ada typo di detik 08: “viscose”, bukan “viscosee”.' },
        { staff: false, body: '🧪 Typo sudah saya catat. Sekalian saya perbesar subtitle agar terbaca di layar kecil.', reply: 5 },
        { staff: true, body: '🧪 Musik agak menutupi voice-over. Bisa turunkan sekitar 20%?' },
        { staff: false, body: '🧪 Bisa, saya turunkan.\nVoice-over tetap normal, musik fade-out di akhir.', reply: 7 },
        { staff: true, body: '🧪 Oke 👍' },
        { staff: false, body: '🧪 Perubahan warna sudah selesai. Tolong cek khusus warna hijab saat dekat jendela karena pencahayaannya berbeda dari scene meja.' },
        { staff: true, body: '🧪 Scene jendela sudah lebih natural. Hindari menambah saturasi lagi.', reply: 10 },
        { staff: false, body: '🧪 Untuk closing, CTA tetap “cek produk” atau diganti?' },
        { staff: true, body: '🧪 Tetap “cek produk”. Jangan cantumkan harga karena bisa berubah.', reply: 12 },
        { staff: false, body: '🧪 Siap, export MOV dengan resolusi asli. Saya tidak menambahkan watermark.' },
        { staff: true, body: '🧪 Terima kasih. Ini hanya percakapan contoh, belum keputusan Approve.' },
        { staff: false, body: '🧪 Besok saya cek lagi timing subtitle dan kirim catatan kalau ada yang kurang.' },
        { staff: true, body: '🧪 Baik, pastikan file Drive tetap bisa diakses lewat link.', reply: 16 },
      ]
      let added = 0
      for (const revision of revisions) {
        // Stable fixture IDs make repeated seeding a no-op. Dates cover three WIB days.
        const start = Date.parse(`${businessDateToday()}T09:00:00+07:00`) - 2 * 86400_000
        for (const [index, item] of scenarios.entries()) {
          const id = `dummy-chat-${revision.id}-${index}`
          const rows = await tx.insert(creatorSpaceDiscussionMessages).values({ id, submissionId, sourceRevisionId: revision.id, authorKind: item.staff ? 'staff' : 'freelancer', staffId: item.staff ? staffId : null, freelancerId: item.staff ? null : 'dummy-freelance-profile', authorKey: item.staff ? `staff:${staffId}` : 'freelancer:dummy-freelance-profile', authorName: item.staff ? '🧪 Dummy Reviewer' : '🧪 Dummy Freelancer', requestId: id, body: item.body, replyToMessageId: item.reply === undefined ? null : `dummy-chat-${revision.id}-${item.reply}`, createdAt: new Date(start + Math.floor(index / 6) * 86400_000 + (index % 6) * 7 * 60_000).toISOString() }).onConflictDoNothing().returning()
          added += rows.length
        }
      }
      return added
    })
  }
  return NextResponse.json({ ...result, chatAdded, chatSubmissionCode: seedChat ? 'FR-001-0001' : null, previewSubmissionId: previewDriveUrl ? 'dummy-freelance-submission-1' : null })
}
