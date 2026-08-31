import { and, asc, desc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, hunts, contentProducts, contents, postings, tasks } from '@/db/schema'
import { photoPublicUrl } from './r2'
import { startOfTodayIso } from './day-window'
import { memberNameMap, picDisplayName } from './pic'

/**
 * Read-only content queries exposed to agents via the MCP tools
 * (listContentPhotos / getTrackerSummary). Mirrors the data behind the
 * /content gallery and the tracker page — read-only by design: no master-data
 * mutations are reachable through these helpers.
 */

export interface ContentPhoto {
  id: string
  filename: string
  /** Public storage URL — what an agent would embed on Threads. */
  url: string | null
  productId: string | null
  productName: string
  brand: string
  picName: string
  /** Snapshot Shopee link of the primary product (position 1). */
  affiliateLink: string | null
}

/** Clamp helper shared by both read tools. */
function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(value ?? fallback))
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(n, min), max)
}

export async function listContentPhotos(
  db: DbConnection,
  opts: { limit?: number; productId?: string } = {},
): Promise<ContentPhoto[]> {
  const limit = clamp(opts.limit, 20, 1, 50)

  // Same shape as the single-product era: newest first, ONE product per item
  // in the response — the PRIMARY featured product (photo_products position 1).
  // Only single contents are exposed — agents embed url as an IMAGE on Threads;
  // carousel/reel assets have no place in a task payload.
  const rows = await db
    .select({
      id: contents.id,
      filename: contents.filename,
      picName: contents.picName,
      picMemberId: contents.picMemberId,
    })
    .from(contents)
    .where(eq(contents.jenis, 'single_photo'))
    .orderBy(desc(contents.uploadedAt))
    .limit(limit + (opts.productId ? 200 : 0)) // overfetch when filtering downstream
  // Independent lookups (MCP listContentPhotos / getTrackerSummary read them) —
  // fetched together instead of one after the other.
  const [productRows, memberNames] = await Promise.all([
    db.select().from(contentProducts).orderBy(asc(contentProducts.position)),
    memberNameMap(db),
  ])
  const productsByPhoto = new Map<string, typeof productRows>()
  for (const r of productRows) {
    const list = productsByPhoto.get(r.contentId) ?? []
    list.push(r)
    productsByPhoto.set(r.contentId, list)
  }

  const filtered = opts.productId
    ? rows.filter((p) => productsByPhoto.get(p.id)?.some((r) => r.productId === opts.productId))
    : rows

  return filtered.slice(0, limit).map((p) => {
    let url: string | null = null
    try {
      url = photoPublicUrl(p.filename)
    } catch {
      url = null // S3_PUBLIC_URL unconfigured — surface null rather than crash
    }
    const primary = productsByPhoto.get(p.id)?.[0]
    return {
      id: p.id,
      filename: p.filename,
      url,
      productId: primary?.productId ?? null,
      productName: primary?.productName ?? '',
      brand: primary?.brand ?? '',
      picName: picDisplayName(p.picMemberId, p.picName, memberNames) ?? '',
      affiliateLink: primary?.shopeeLink ?? null,
    }
  })
}

export interface TrackerSummary {
  tasksByStatus: { pending: number; assigned: number; done: number; failed: number }
  accounts: Array<{ username: string; dailyLimit: number; usedToday: number; remainingToday: number }>
  newHunts: number
  recentPostings: Array<{ accountUsername: string; commentPermalink: string; postedAt: string }>
}

/**
 * Compact tracker state for agent self-monitoring: how close each account is
 * to its daily quota and whether reports landed. The "today" boundary is the
 * pinned WIB day-window (lib/day-window.ts) — NOT a local-midnight variant.
 */
export async function getTrackerSummary(db: DbConnection): Promise<TrackerSummary> {
  const [taskCounts, activeAccounts, usedRows, newHuntCount, recent] = await Promise.all([
    db.select({ status: tasks.status, count: sql<number>`count(*)` }).from(tasks).groupBy(tasks.status),
    db.select().from(accounts).where(and(eq(accounts.status, 'active'), isNotNull(accounts.dailyLimit))),
    db
      .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
      .from(postings)
      .where(gte(postings.postedAt, startOfTodayIso(new Date())))
      .groupBy(postings.accountId),
    db.select({ count: sql<number>`count(*)` }).from(hunts).where(eq(hunts.status, 'new')),
    db.select().from(postings).orderBy(desc(postings.postedAt)).limit(5),
  ])

  const usernameById = new Map(activeAccounts.map((a) => [a.id, a.username]))
  const usedToday = new Map(usedRows.map((r) => [r.accountId, Number(r.count)]))

  return {
    tasksByStatus: {
      pending: countFor(taskCounts, 'pending'),
      assigned: countFor(taskCounts, 'assigned'),
      done: countFor(taskCounts, 'done'),
      failed: countFor(taskCounts, 'failed'),
    },
    accounts: activeAccounts.map((a) => ({
      username: a.username,
      dailyLimit: a.dailyLimit ?? 0, // where-clause guarantees non-null
      usedToday: usedToday.get(a.id) ?? 0,
      remainingToday: Math.max(0, (a.dailyLimit ?? 0) - (usedToday.get(a.id) ?? 0)),
    })),
    newHunts: Number(newHuntCount[0]?.count ?? 0),
    recentPostings: recent.map((p) => ({
      accountUsername: usernameById.get(p.accountId) ?? p.accountId,
      commentPermalink: p.commentPermalink,
      postedAt: p.postedAt,
    })),
  }
}

function countFor(rows: Array<{ status: string; count: number }>, status: string): number {
  return Number(rows.find((r) => r.status === status)?.count ?? 0)
}
