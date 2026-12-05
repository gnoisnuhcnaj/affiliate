import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { detectPlatformByMarker } from './link-validation'
import {
  SOCIAL_PLATFORMS,
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  products,
  publicationAttempts,
  teamMembers,
  unggahanCartProducts,
  unggahanProducts,
  unggahans,
  workspaceDevices,
} from '@/db/schema'
import { libraryItemLabel } from './photos'
import type { RegisteredTag } from './tag-registry'
import { businessDateToday } from './day-window'

/**
 * Normalize a pasted post link into a parseable absolute URL.
 *
 * Staff paste whatever the share sheet gives them, which is often bare
 * ("threads.net/@aku/post/123" or "www.threads.net/..."). `new URL()` cannot
 * tell a host from a path without a scheme, so those fail outright. Adding
 * the scheme here means a pasted link just works.
 *
 * Returns null when the input is not a usable post link at all — no host, or a
 * host that is not a domain (guards against "https:///p/CODE", which the parser
 * would otherwise happily read as host "p").
 */
export function normalizePostUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (trimmed.length === 0 || trimmed.length > 2048) return null
  let url: URL
  try {
    url = new URL(trimmed)
    if (!/^https?:$/.test(url.protocol)) return null
  } catch {
    // No scheme (or otherwise unparseable) — retry with https:// prepended.
    try {
      url = new URL(`https://${trimmed}`)
    } catch {
      return null
    }
  }
  // A bare host with no dot isn't a public domain — "https://p/CODE" and
  // pasted post IDs like "CdgDummySeed01" both land here.
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null
  return url.toString()
}

/**
 * Platform detection from a post URL's host. Kept generous with subdomains
 * (vt./www./live./s.) because staff paste whatever the share sheet gives them.
 */
export function detectPlatform(rawUrl: string): string | null {
  let host: string
  try {
    const url = new URL(rawUrl.trim())
    if (!/^https?:$/.test(url.protocol)) return null
    host = url.hostname.toLowerCase()
  } catch {
    return null
  }
  const isSelfOrSub = (base: string) => host === base || host.endsWith(`.${base}`)
  if (isSelfOrSub('threads.net') || isSelfOrSub('threads.com')) return 'threads'
  if (isSelfOrSub('facebook.com') || isSelfOrSub('fb.watch') || isSelfOrSub('fb.com')) return 'facebook'
  if (isSelfOrSub('instagram.com')) return 'instagram'
  if (isSelfOrSub('tiktok.com') || isSelfOrSub('tiktokv.com')) return 'tiktok'
  if (isSelfOrSub('shopee.co.id') || isSelfOrSub('shopee.id')) return 'shopee'
  return null
}

/**
 * Best-effort handle suggestion: @-prefixed first path segment (TikTok/Threads)
 * or a bare profile-style segment on Facebook/Instagram only (their share hosts
 * like fb.watch carry opaque IDs, not handles), skipping reserved post/system
 * paths (/p/, /reel/, /watch, /share, …). Null when the URL shape carries no
 * handle — manual account choice stays available either way.
 */
const BARE_HANDLE_HOSTS = ['instagram.com', 'facebook.com', 'fb.com']
const RESERVED_SEGMENTS = new Set([
  'p', 'reel', 'reels', 'tv',
  'explore', 'stories', 'accounts',
  'watch', 'share', 'shares', 'groups', 'events', 'marketplace', 'gaming',
  'people', 'pages', 'profile.php', 'permalink', 'photo', 'video', 'live',
  'hashtag', 'search', 'login',
])

export function suggestSocialAccountHandle(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim())
    if (!detectPlatform(rawUrl)) return null
    const segment = url.pathname.split('/').filter(Boolean)[0]
    if (!segment) return null
    if (segment.startsWith('@')) return segment.toLowerCase()
    // Bare segments are only trusted on profile-style hosts, when they look
    // like a username and are not a reserved path (instagram.com/p/CODE).
    const bareHostOk = BARE_HANDLE_HOSTS.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
    )
    if (!bareHostOk) return null
    const looksLikeHandle = /^[a-z0-9._-]{2,50}$/i.test(segment) && /\D/.test(segment)
    if (!looksLikeHandle || RESERVED_SEGMENTS.has(segment.toLowerCase())) return null
    return `@${segment.toLowerCase()}`
  } catch {
    return null
  }
}

/**
 * Brand-lock (TikTok only): the FIRST picked product locks its brand, and only
 * same-brand products stay selectable. Other platforms mix brands freely. The
 * first pick itself always stays selectable so removing it releases the lock.
 */
export function selectableProductIds(
  products: Array<{ id: string; brand: string }>,
  platform: string,
  selectedIds: string[],
): Set<string> {
  if (platform !== 'tiktok' || selectedIds.length === 0) {
    return new Set(products.map((p) => p.id))
  }
  const lockedBrand = products.find((p) => p.id === selectedIds[0])?.brand
  if (!lockedBrand) return new Set(products.map((p) => p.id))
  return new Set(products.filter((p) => p.brand === lockedBrand).map((p) => p.id))
}

/** Indonesian error message, or null when the input is valid. Pure — no DB access. */
export function validateUnggahan(body: {
  contentId?: string
  socialAccountId?: string
  linkUpload?: string
  platform?: string
  uploadedAt?: string
  caption?: string
  music?: string
  productIds?: string[]
}): string | null {
  if (!body.productIds || body.productIds.length === 0) return 'Pilih minimal satu produk'
  if (!body.contentId?.trim()) return 'Content wajib dipilih'
  if (!body.socialAccountId?.trim()) return 'Akun sosmed wajib dipilih'
  if (!(SOCIAL_PLATFORMS as readonly string[]).includes(body.platform ?? '')) {
    return 'Platform harus threads, facebook, instagram, tiktok, atau shopee'
  }
  // The post link belongs to the completion step (added via edit after
  // posting) — its format is enforced when present, never its presence.
  if (body.linkUpload !== undefined && body.linkUpload.trim() !== '') {
    const normalized = normalizePostUrl(body.linkUpload)
    if (normalized === null) return 'Link upload harus URL postingan yang valid'
    // Detection is a UX assist, never a gate: reject ONLY when the link clearly
    // belongs to another known platform. Marker match, not a host list
    // (2026-09-24) — `shopee.com`, `shopee.com.br` and the `shp.ee` shortener
    // are all Shopee, and a host list rejects them while chasing variants
    // forever. Unrecognized hosts (bit.ly) pass so staff's choice stands.
    const detected = detectPlatformByMarker(normalized)
    if (detected !== null && detected !== body.platform) {
      return 'Link bukan berasal dari platform yang dipilih'
    }
  }
  if (body.uploadedAt !== undefined && body.uploadedAt.trim() !== '') {
    const date = body.uploadedAt.trim()
    if (!/^\d{4}-\d{2}-\d{2}/.test(date) || Number.isNaN(new Date(date).getTime())) {
      return 'Tanggal upload tidak valid'
    }
  }
  return null
}

export interface AttemptView {
  kind: string
  attemptNumber: number
  failureCode: string | null
  failureMessage: string | null
  failedAt: string
}

export interface UnggahanView {
  id: string
  itemId: string
  itemName: string
  /** ID Content "NNN-S/C/R" (CONTEXT.md) — null on legacy rows without one. */
  contentCode: string | null
  itemType: string
  platform: string
  socialAccountId: string
  accountName: string
  handledBy: string
  /** PIC as a real person; null on legacy rows (badge fallback in the UI). */
  picMemberId: string | null
  picName: string | null
  /** How this publication went out: 'auto' | 'manual'. */
  method: 'auto' | 'manual'
  /** How the CONTENT asset was produced; null on legacy Content rows. */
  creationMethod: string | null
  creatorName?: string | null
  /**
   * The Content's free-form labels (2026-10-07), shared by every publication of
   * that Content. `[]` when the Content has none.
   */
  tags: string[]
  tagDetails: RegisteredTag[]
  /** The Komentar Sendiri text that went out; null when it has no comment. */
  commentText: string | null
  /** Cart attestation; null when nobody ever confirmed one. */
  cartConfirmed: boolean | null
  /**
   * Products confirmed in the TikTok cart — a subset of `products`, filled days
   * after the upload. Read it through `productIsCarted` (lib/cart-status.ts)
   * rather than directly: that helper also applies the older all-or-nothing
   * attestation in `cartConfirmed`, which carries no ticks at all.
   */
  cartProductIds: string[]
  /** Failed automatic attempts of this publication, newest first. */
  failedAttempts: AttemptView[]
  /** Products marketed by this publication, in selection order. */
  products: { id: string; name: string }[]
  linkUpload: string
  uploadedAt: string
  /**
   * The Komentar Sendiri link and when it went out, read from the `comment`
   * stage. Null on three different situations that must not look alike to a
   * reader: a platform that has no comment stage at all, a stage that exists
   * but has not been recorded yet, and an Unggahan with no queue row.
   */
  linkComment: {
    url: string
    at: string
    precision: string | null
    /** 'auto' | 'manual' | null — how the COMMENT was recorded (2026-10-01). */
    method: string | null
    /** Who recorded it, resolved to a team name; null when never recorded. */
    picName: string | null
  } | null
  caption: string | null
  music: string | null
  notes: string | null
  /** Denormalized latest measurement + delta vs previous snapshot. */
  latestMetrics: Record<string, number> | null
  latestDelta: Record<string, number> | null
  latestMeasuredAt: string | null
  refreshStatus: string
  lastSyncStatus?: string | null
  lastSyncAttemptAt?: string | null
  lastSyncCompletedAt?: string | null
  lastSyncError?: string | null
  /** Execution provider (`'mobile-mcp'`, `'buffer'`, `'postnify'`, etc.), when uploaded automatically. */
  providerId?: string | null
  /** Bound physical Android device id when uploaded via Mobile MCP. */
  mobileDeviceId?: string | null
  /** Friendly HP name when uploaded via Mobile MCP. */
  mobileDeviceName?: string | null
}

/** All Unggahan rows, newest upload first — enriched for the tracking table. */
export async function listUnggahans(db: DbConnection): Promise<UnggahanView[]> {
  const { listContentTagDetails } = await import('./api-tags')
  const tagDetails = await listContentTagDetails(db)
  const { listCreators } = await import('./api-creators')
  const creatorNames = new Map((await listCreators(db)).map((creator) => [creator.id, creator.name]))
  // Every lookup below only needs `db` (or an id it already has), so they run
  // concurrently instead of queueing six round-trips on every /uploaded render.
  const [rows, photoRows, accountRows, productRows, assetProductRows, memberRows, attemptRows, commentStageRows, cartRows, deviceRows] = await Promise.all([
    db.select().from(unggahans).orderBy(desc(unggahans.uploadedAt), desc(unggahans.createdAt)),
    db.select().from(contents),
    db.select().from(accounts),
    db
      .select({ unggahanId: unggahanProducts.unggahanId, id: products.id, name: products.name })
      .from(unggahanProducts)
      .innerJoin(products, eq(products.id, unggahanProducts.productId))
      .orderBy(asc(unggahanProducts.position)),
    db.select().from(contentProducts).orderBy(asc(contentProducts.position)),
    db.select({ id: teamMembers.id, name: teamMembers.name }).from(teamMembers),
    // Attempts hang off the queue row, not the Unggahan — a stage can fail long
    // before any publication exists. The join through `auto_schedule_queue`
    // bridges the two, and an Unggahan with no queue row (every TikTok and
    // Quick Report one) simply has no attempts to show.
    db
      .select({
        unggahanId: autoScheduleQueue.unggahanId,
        kind: publicationAttempts.kind,
        attemptNumber: publicationAttempts.attemptNumber,
        failureCode: publicationAttempts.failureCode,
        failureMessage: publicationAttempts.failureMessage,
        failedAt: publicationAttempts.failedAt,
      })
      .from(publicationAttempts)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, publicationAttempts.queueId))
      .orderBy(desc(publicationAttempts.failedAt)),
    // The Komentar Sendiri link, read from the `comment` stage the same way the
    // attempts are: through `auto_schedule_queue`, because the stage hangs off
    // the queue row and the queue row points back at the Unggahan. Rows created
    // outside Auto Schedule (every TikTok and Quick Report one) have no queue
    // row at all and so contribute nothing here — the join drops them rather
    // than yielding a stage-less null to sort around.
    // The comment's METHOD and RECORDER, alongside its link. Both live on the
    // stage rather than the Unggahan: the comment is a stage of a queue row,
    // and the post beside it may have gone out by a different person entirely —
    // which is why /uploaded splits `Metode Post` / `Metode Komentar` and
    // `PIC Post` / `PIC Komentar` (2026-10-01). Read together with the link so
    // the three columns can never describe different comments.
    db
      .select({
        unggahanId: autoScheduleQueue.unggahanId,
        resultUrl: autoScheduleStages.resultUrl,
        resultAt: autoScheduleStages.resultAt,
        timePrecision: autoScheduleStages.timePrecision,
        method: autoScheduleStages.method,
        recordedByMemberId: autoScheduleStages.recordedByMemberId,
      })
      .from(autoScheduleStages)
      .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
      .where(eq(autoScheduleStages.kind, 'comment')),
    // The cart ticks, straight off the Unggahan — no join through the queue
    // here, because a TikTok publication is exactly the row that has none.
    db
      .select({ unggahanId: unggahanCartProducts.unggahanId, productId: unggahanCartProducts.productId })
      .from(unggahanCartProducts),
    db.select({ id: workspaceDevices.id, name: workspaceDevices.name }).from(workspaceDevices),
  ])
  const deviceNameById = new Map(deviceRows.map((d) => [d.id, d.name]))
  const photoById = new Map(photoRows.map((p) => [p.id, p]))
  const accountById = new Map(accountRows.map((a) => [a.id, a]))
  // Primary featured product per asset (position 1) feeds the brand · product
  // part of the display label.
  const primaryByPhoto = new Map<string, { brand: string | null; productName: string | null }>()
  for (const r of assetProductRows) {
    if (!primaryByPhoto.has(r.contentId)) primaryByPhoto.set(r.contentId, { brand: r.brand, productName: r.productName })
  }
  const memberNameById = new Map(memberRows.map((m) => [m.id, m.name]))
  const productsByUnggahan = new Map<string, { id: string; name: string }[]>()
  for (const row of productRows) {
    const list = productsByUnggahan.get(row.unggahanId) ?? []
    list.push({ id: row.id, name: row.name })
    productsByUnggahan.set(row.unggahanId, list)
  }
  const cartByUnggahan = new Map<string, string[]>()
  for (const row of cartRows) {
    const list = cartByUnggahan.get(row.unggahanId) ?? []
    list.push(row.productId)
    cartByUnggahan.set(row.unggahanId, list)
  }
  // `null` here is the queue row's nullable back-reference, not a publication
  // with no attempts — those two must not collapse into an empty list each.
  const attemptsByUnggahan = new Map<string, AttemptView[]>()
  for (const row of attemptRows) {
    if (!row.unggahanId) continue
    const list = attemptsByUnggahan.get(row.unggahanId) ?? []
    list.push({
      kind: row.kind,
      attemptNumber: row.attemptNumber,
      failureCode: row.failureCode,
      failureMessage: row.failureMessage,
      failedAt: row.failedAt,
    })
    attemptsByUnggahan.set(row.unggahanId, list)
  }
  // At most one `comment` stage per queue row (unique index on queueId+kind),
  // but a publication could in principle be reached by more than one queue row,
  // so the newest recorded link wins rather than whichever the query returned
  // first.
  const commentStageByUnggahan = new Map<
    string,
    { url: string; at: string; precision: string | null; method: string | null; picName: string | null }
  >()
  for (const row of commentStageRows) {
    if (!row.unggahanId || !row.resultUrl) continue
    const existing = commentStageByUnggahan.get(row.unggahanId)
    if (existing && existing.at > (row.resultAt ?? '')) continue
    commentStageByUnggahan.set(row.unggahanId, {
      url: row.resultUrl,
      at: row.resultAt ?? '',
      precision: row.timePrecision,
      method: row.method,
      // Resolved through the same member map the publication's own PIC uses, so
      // both columns print a team name rather than a raw id. Null when the
      // stage predates the column, which the column reads as "not recorded"
      // rather than inventing a person.
      picName: row.recordedByMemberId ? (memberNameById.get(row.recordedByMemberId) ?? null) : null,
    })
  }

  return rows.map((u) => {
    const item = photoById.get(u.contentId)
    const primary = primaryByPhoto.get(u.contentId)
    return {
      id: u.id,
      itemId: u.contentId,
      itemName: libraryItemLabel(
        item ? { judul: item.judul, brand: primary?.brand ?? null, productName: primary?.productName ?? null } : undefined,
      ),
      contentCode: item?.contentCode ?? null,
      itemType: item?.jenis ?? '',
      platform: u.platform,
      socialAccountId: u.socialAccountId,
      accountName: accountById.get(u.socialAccountId)?.username ?? '(akun terhapus)',
      handledBy: accountById.get(u.socialAccountId)?.handledBy ?? 'human',
      picMemberId: u.picMemberId,
      picName: u.picMemberId ? (memberNameById.get(u.picMemberId) ?? null) : null,
      method: u.method as 'auto' | 'manual',
      creationMethod: item?.creationMethod ?? null,
      creatorName: item?.creatorId ? creatorNames.get(item.creatorId) ?? null : null,
      // From the CONTENT, not the unggahan row (2026-10-07): a tag labels the
      // asset, so every publication of one Content reports the same labels.
      // `normalizeTags` because the value crosses a process boundary here.
      tags: (tagDetails.get(u.contentId) ?? []).map((tag) => tag.name),
      tagDetails: tagDetails.get(u.contentId) ?? [],
      commentText: u.commentText,
      cartConfirmed: u.cartConfirmed,
      cartProductIds: cartByUnggahan.get(u.id) ?? [],
      failedAttempts: attemptsByUnggahan.get(u.id) ?? [],
      products: productsByUnggahan.get(u.id) ?? [],
      linkUpload: u.linkUpload,
      uploadedAt: u.uploadedAt,
      linkComment: commentStageByUnggahan.get(u.id) ?? null,
      caption: u.caption,
      music: u.music,
      notes: u.notes,
      latestMetrics: (u.latestMetrics as Record<string, number> | null) ?? null,
      latestDelta: (u.latestDelta as Record<string, number> | null) ?? null,
      latestMeasuredAt: u.latestMeasuredAt,
      refreshStatus: u.refreshStatus,
      lastSyncStatus: u.lastSyncStatus,
      lastSyncAttemptAt: u.lastSyncAttemptAt,
      lastSyncCompletedAt: u.lastSyncCompletedAt,
      lastSyncError: u.lastSyncError,
      providerId: u.providerId ?? null,
      mobileDeviceId: u.providerId === 'mobile-mcp' ? (u.providerAccountId ?? null) : null,
      mobileDeviceName:
        u.providerId === 'mobile-mcp' && u.providerAccountId
          ? (deviceNameById.get(u.providerAccountId) ?? 'HP Kantor')
          : null,
    }
  })
}

export interface UnggahanInput {
  contentId: string
  platform: string
  socialAccountId: string
  /** Public post URL; empty at creation, filled in via edit after posting. */
  linkUpload?: string
  uploadedAt?: string
  caption?: string
  music?: string
  notes?: string
  /**
   * How this went out. Omitted by every manual path, which is correct: the
   * column's default IS 'manual', and naming it at each of the three manual
   * call sites would say the same thing three times.
   */
  method?: 'auto' | 'manual'
  /**
   * The Komentar Sendiri text that went out, captured when the comment stage is
   * recorded. Only ever SET, never read back from the draft on edit — the draft
   * is editable after the post, so re-deriving from it would rewrite history.
   */
  commentText?: string | null
  /** PIC team member id; null keeps the row without a person attribution. */
  picMemberId?: string | null
  /**
   * Cart attestation, TikTok backfill only (Shopee's lives on
   * auto_schedule_stages): staff assert every featured product went into the
   * cart. Undefined keeps the row without an attestation.
   *
   * Preferred over `cartConfirmed` where both are available — it survives a
   * partial fill, which is the normal state for days after an upload. Kept as
   * a separate input because rows recorded before the per-product table
   * existed carry only this, and `productIsCarted` honours either proof.
   */
  cartConfirmed?: boolean
  /**
   * Which marketed products staff confirmed went into the TikTok cart.
   *
   * OMITTED leaves the ticks untouched (the partial-update contract); an empty
   * array is a real answer meaning "none of them", and unticks everything.
   * Every id must be one of the Unggahan's own products — see the guard in the
   * route handlers, which is the only place that knows them.
   */
  cartProductIds?: string[]
  /** Products marketed by this publication, in selection order. */
  productIds: string[]
}

/** Replace the product selection of one Unggahan, keeping the given order. */
async function setUnggahanProducts(db: DbConnection, unggahanId: string, productIds: string[]): Promise<void> {
  const uniqueIds = [...new Set(productIds)]
  await db.delete(unggahanProducts).where(eq(unggahanProducts.unggahanId, unggahanId))
  if (uniqueIds.length === 0) return
  await db.insert(unggahanProducts).values(
    uniqueIds.map((productId, position) => ({ id: nanoid(), unggahanId, productId, position })),
  )
}

/**
 * Replace the cart ticks of one Unggahan — a FULL replacement, not a merge.
 *
 * Delete-then-insert rather than a diff, the same call `setUnggahanProducts`
 * makes: unticking a product has to actually remove the row, and a merge
 * could never express that. Deliberately NOT called when the caller omits
 * `cartProductIds` — see `updateUnggahan` — so a PATCH that says nothing
 * about the cart leaves it exactly as it was.
 */
async function setUnggahanCartProducts(
  db: DbConnection,
  unggahanId: string,
  productIds: string[],
): Promise<void> {
  const uniqueIds = [...new Set(productIds)]
  await db.delete(unggahanCartProducts).where(eq(unggahanCartProducts.unggahanId, unggahanId))
  if (uniqueIds.length === 0) return
  await db.insert(unggahanCartProducts).values(
    uniqueIds.map((productId) => ({ id: nanoid(), unggahanId, productId })),
  )
}

/**
 * A create refused because the Content × platform pair is already published.
 *
 * Its own type so a caller can tell "you already recorded this" apart from a
 * genuine failure. Every create route maps it to a 400 with the message; the
 * engine's reconcile path lets it propagate, where it correctly aborts a
 * duplicate rather than silently logging a second copy of one post.
 */
export class UnggahanDuplicateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnggahanDuplicateError'
  }
}

/**
 * Is this Content already published on that platform? One row per pair.
 *
 * One Content × one platform = one Unggahan (2026-09-30). A second row for
 * the same pair is not history — a repost is recorded as a NEW Content, so
 * the pair is what identifies a publication. Two rows for one pair split the
 * metrics, the cart, and the edit form across each other, and no one could
 * say which one was the real post.
 *
 * A correction is NOT a second row: the existing Unggahan is edited (PATCH),
 * which is what `updateUnggahan` is for.
 *
 * Compared against the CONTENT's own platform, not the row's, so a caller
 * that changes the platform on the same row is judged by where it lands.
 */
export async function hasUnggahanForPlatform(
  db: DbConnection,
  contentId: string,
  platform: string,
  /** A row being edited is excluded, or moving a row to a taken platform fails. */
  exceptUnggahanId?: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: unggahans.id })
    .from(unggahans)
    .where(
      and(
        eq(unggahans.contentId, contentId),
        eq(unggahans.platform, platform),
        ...(exceptUnggahanId ? [ne(unggahans.id, exceptUnggahanId)] : []),
      ),
    )
    .limit(1)
  return rows.length > 0
}

/**
 * Register one publication. uploadedAt defaults to today (YYYY-MM-DD).
 *
 * REFUSES a second Unggahan for a Content × platform pair the caller has
 * already stored (one publication = one pair, 2026-09-30). Enforced HERE
 * rather than in each caller because there are five of them — the two upload
 * routes, the manual-stage recorder, the engine's reconcile path, and Content
 * creation — and a rule kept per-caller is a rule that is one refactor away
 * from being enforced in four places out of five. A repost is a NEW Content;
 * correcting a record is `updateUnggahan`.
 */
export async function createUnggahan(db: DbConnection, input: UnggahanInput): Promise<string> {
  if (await hasUnggahanForPlatform(db, input.contentId.trim(), input.platform.trim())) {
    throw new UnggahanDuplicateError(
      'Content ini sudah punya unggahan di platform tersebut — edit barisnya, jangan buat baru',
    )
  }
  const id = nanoid()
  try {
    return await db.transaction(async (tx) => {
      const connection = tx as DbConnection
      await tx.insert(unggahans).values({
        id,
        contentId: input.contentId.trim(),
        platform: input.platform.trim(),
        socialAccountId: input.socialAccountId.trim(),
        // Scheme-less staff links become absolute URLs for browser/agent consumers.
        linkUpload: normalizePostUrl(input.linkUpload ?? '') ?? '',
        uploadedAt: input.uploadedAt?.trim() || businessDateToday(),
        caption: input.caption?.trim() || null,
        music: input.music?.trim() || null,
        notes: input.notes?.trim() || null,
        picMemberId: input.picMemberId ?? null,
        ...(input.method !== undefined ? { method: input.method } : {}),
        ...(input.cartConfirmed !== undefined ? { cartConfirmed: input.cartConfirmed } : {}),
      })
      await setUnggahanProducts(connection, id, input.productIds)
      if (input.cartProductIds !== undefined) {
        await setUnggahanCartProducts(connection, id, input.cartProductIds)
      }
      return id
    })
  } catch (error) {
    if (isPublicationConflict(error)) {
      throw new UnggahanDuplicateError('Content ini sudah punya unggahan di platform tersebut — edit barisnya, jangan buat baru')
    }
    throw error
  }
}

/** Drizzle wraps the driver error; map only this invariant's unique violation. */
function isPublicationConflict(error: unknown): boolean {
  const seen = new Set<object>()
  let current = error
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current)
    const detail = current as { code?: unknown; constraint?: unknown; cause?: unknown }
    if (detail.code === '23505' && detail.constraint === 'unggahans_content_platform_unique') return true
    current = detail.cause
  }
  return false
}

/** Update an Unggahan. Fields left undefined keep their current value. */
export async function updateUnggahan(db: DbConnection, id: string, updates: Partial<UnggahanInput>): Promise<void> {
  const set: Record<string, unknown> = {}
  if (updates.platform !== undefined) set.platform = updates.platform.trim()
  if (updates.socialAccountId !== undefined) set.socialAccountId = updates.socialAccountId.trim()
  if (updates.linkUpload !== undefined) {
    set.linkUpload = normalizePostUrl(updates.linkUpload) ?? updates.linkUpload.trim()
  }
  if (updates.uploadedAt !== undefined && updates.uploadedAt.trim() !== '') set.uploadedAt = updates.uploadedAt.trim()
  if (updates.caption !== undefined) set.caption = updates.caption.trim() || null
  if (updates.music !== undefined) set.music = updates.music.trim() || null
  if (updates.notes !== undefined) set.notes = updates.notes.trim() || null
  if (updates.picMemberId !== undefined) set.picMemberId = updates.picMemberId
  if (updates.cartConfirmed !== undefined) set.cartConfirmed = updates.cartConfirmed
  if (updates.method !== undefined) set.method = updates.method
  if (updates.commentText !== undefined) set.commentText = updates.commentText?.trim() || null
  try {
    await db.transaction(async (tx) => {
      const connection = tx as DbConnection
      if (Object.keys(set).length > 0) {
        await tx.update(unggahans).set(set).where(eq(unggahans.id, id))
      }
      if (updates.productIds !== undefined) {
        await setUnggahanProducts(connection, id, updates.productIds)
      }
      // Omitted means untouched: caption edits never clear delayed cart work.
      if (updates.cartProductIds !== undefined) {
        await setUnggahanCartProducts(connection, id, updates.cartProductIds)
      }
    })
  } catch (error) {
    if (isPublicationConflict(error)) {
      throw new UnggahanDuplicateError('Content ini sudah punya unggahan di platform tersebut — edit barisnya, jangan buat baru')
    }
    throw error
  }
}

/** Current product ids of one Unggahan, in selection order — for PATCH merge validation. */
export async function getUnggahanProductIds(db: DbConnection, id: string): Promise<string[]> {
  const rows = await db
    .select({ productId: unggahanProducts.productId })
    .from(unggahanProducts)
    .where(eq(unggahanProducts.unggahanId, id))
    .orderBy(asc(unggahanProducts.position))
  return rows.map((r) => r.productId)
}

/**
 * Are these cart ticks a subset of the products this Unggahan markets?
 *
 * The rule the cart depends on: only something already marketed can be
 * "in the cart". Without it, `cartProductIds` would be a second, unguarded way
 * to attach any registry product to any publication — and one that skips the
 * TikTok brand-lock the picker enforces, so a post could claim a cart for a
 * product it never carried.
 *
 * An empty list is vacuously valid: "none of them ticked" is a real answer.
 */
export function cartTicksAreOwnProducts(
  cartProductIds: readonly string[],
  ownProductIds: readonly string[],
): boolean {
  if (cartProductIds.length === 0) return true
  const own = new Set(ownProductIds)
  return cartProductIds.every((id) => own.has(id))
}

/** True when every id exists in the products registry. */
export async function allProductsExist(db: DbConnection, productIds: string[]): Promise<boolean> {
  if (productIds.length === 0) return false
  const rows = await db.select({ id: products.id }).from(products).where(inArray(products.id, productIds))
  return rows.length === new Set(productIds).size
}

/** Delete one Unggahan — always allowed; guards live on the library item/Akun Sosmed. */
export async function deleteUnggahan(db: DbConnection, id: string): Promise<void> {
  await db.delete(unggahans).where(eq(unggahans.id, id))
}
