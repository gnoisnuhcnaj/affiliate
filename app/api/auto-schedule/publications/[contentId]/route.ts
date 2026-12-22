import { and, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow, type DbConnection } from '@/db'
import { accounts, contents, unggahans } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { accountIdentityKey, normalizeUsername } from '@/lib/auto-schedule'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { getPublicationView, sanitizeCommentBlocks, savePublication } from '@/lib/publication-draft'

type TikTokCartStatusValue = 'unreviewed' | 'not_ready' | 'ready'

function normalizeTikTokCartStatus(value: string | null | undefined): TikTokCartStatusValue {
  if (value === 'ready' || value === 'not_ready') return value
  return 'unreviewed'
}

async function resolveContentTikTokCartStatus(
  db: DbConnection,
  contentId: string,
): Promise<TikTokCartStatusValue | null> {
  const [content] = await db
    .select({ accountUsername: contents.accountUsername })
    .from(contents)
    .where(eq(contents.id, contentId))
    .limit(1)
  if (!content) return null

  const identity = content.accountUsername?.trim() ? normalizeUsername(content.accountUsername) : ''
  if (identity) {
    const tiktokAccounts = await db
      .select({
        id: accounts.id,
        username: accounts.username,
        groupName: accounts.groupName,
        tiktokCartStatus: accounts.tiktokCartStatus,
      })
      .from(accounts)
      .where(and(eq(accounts.platform, 'tiktok'), isNull(accounts.archivedAt)))
    const matched = tiktokAccounts
      .filter((acc) => accountIdentityKey(acc) === identity)
      .sort((a, b) => a.id.localeCompare(b.id))[0]
    if (matched) return normalizeTikTokCartStatus(matched.tiktokCartStatus)
  }

  const [uploadAccount] = await db
    .select({ tiktokCartStatus: accounts.tiktokCartStatus })
    .from(unggahans)
    .innerJoin(accounts, eq(accounts.id, unggahans.socialAccountId))
    .where(
      and(
        eq(unggahans.contentId, contentId),
        eq(unggahans.platform, 'tiktok'),
        isNull(accounts.archivedAt),
      ),
    )
    .limit(1)
  return uploadAccount ? normalizeTikTokCartStatus(uploadAccount.tiktokCartStatus) : null
}

/**
 * GET/PATCH the shared publication draft for one Content.
 *
 * The draft is shared by every target platform, so it is addressed by Content
 * alone — there is deliberately no per-platform or per-row variant, which is
 * what stops the same Content going out with two different captions.
 */

export async function GET(_request: Request, context: { params: Promise<{ contentId: string }> }) {
  const denied = await requirePagePermission('/content', 'view')
  if (!denied.ok) return denied.response

  const { contentId } = await context.params
  try {
    const db = await getDbOrThrow()
    const view = await getPublicationView(db, contentId)
    if (!view) return NextResponse.json({ error: 'Content tidak ditemukan' }, { status: 404 })
    const tiktokCartStatus = await resolveContentTikTokCartStatus(db, contentId)
    return NextResponse.json({ ...view, tiktokCartStatus })
  } catch (error) {
    console.error('GET publication failed:', error)
    return NextResponse.json({ error: 'Gagal memuat materi publikasi' }, { status: 500 })
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ contentId: string }> }) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const { contentId } = await context.params
  const body = (await request.json().catch(() => null)) as {
    caption?: unknown
    commentText?: unknown
    commentBlocks?: unknown
    expectedRevision?: unknown
  } | null

  // Unsupported write fields are rejected outright rather than ignored: a client
  // that thinks it can set the link list would otherwise believe it succeeded.
  if (body && ('links' in body || 'snapshot' in body || 'lockedAt' in body)) {
    return NextResponse.json(
      { error: 'Field ini tidak bisa diubah dari browser' },
      { status: 400 },
    )
  }

  const caption = typeof body?.caption === 'string' ? body.caption : null
  const commentText = typeof body?.commentText === 'string' ? body.commentText : null
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : null

  if (caption === null || commentText === null) {
    return NextResponse.json({ error: 'Caption dan komentar wajib diisi' }, { status: 400 })
  }
  if (expectedRevision === null) {
    return NextResponse.json({ error: 'Versi materi tidak terbaca — muat ulang halaman' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    const saved = await savePublication(db, contentId, {
      caption,
      commentText,
      commentBlocks: sanitizeCommentBlocks(body?.commentBlocks) ?? undefined,
      expectedRevision,
    })
    const [view, tiktokCartStatus] = await Promise.all([
      getPublicationView(db, contentId),
      resolveContentTikTokCartStatus(db, contentId),
    ])
    return NextResponse.json({ ...saved, ...view, tiktokCartStatus })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan materi publikasi'
    // A stale or locked draft is a conflict, not a bad request: the client has
    // to refetch before it can meaningfully retry.
    const status = /terkunci|sudah berubah/i.test(message) ? 409 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
