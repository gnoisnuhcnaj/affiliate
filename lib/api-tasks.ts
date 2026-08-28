import { and, asc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  collectionContents,
  collections,
  hunts,
  contentProducts,
  contents,
  postings,
  productAffiliateLinks,
  products,
  tasks,
  type AffiliatePlatform,
} from '@/db/schema'
import { isStaleAssigned, pickAccount, type AccountUsage } from './task-assignment'
import { logActivity } from './activity-log'
import { photoPublicUrl } from './r2'
import { startOfTodayIso as pinnedStartOfTodayIso } from './day-window'

export interface AgentTaskPayload {
  taskId: string
  postUrl: string
  authorUsername: string
  // Contract field name stays `photos` — the Hermes agent reads this exact
  // key (docs/openapi.json AgentTask.photos, scripts/agent-mock.ts). The
  // internal domain term is Content; renaming the payload key would break
  // the agent (see ADR-0007 revision 2026-08-28).
  photos: Array<{
    url: string
    affiliateLink: string
    tiktokAffiliateLink: string | null
    productName: string
    brand: string
  }>
  captionTemplate: string
  /** Ready-to-copy caption: the collection template with {link} substituted. Rendered fresh on every fetch. */
  caption: string
  affiliateLink: string
  accountUsername: string
}

function startOfTodayIso(now: Date): string {
  return pinnedStartOfTodayIso(now)
}

/**
 * Fetch pending tasks, recover stale assignments, assign each task to an
 * active account that still has daily capacity, and return agent payloads.
 */
/**
 * Fetch and assign pending tasks atomically using database transaction
 * to prevent race conditions when multiple agents call simultaneously.
 */
export async function fetchAndAssignTasks(db: DbConnection, limit: number): Promise<AgentTaskPayload[]> {
  const now = new Date()

  return db.transaction(async (tx) => {
    // 1. Recover stale assigned tasks first
    const assignedRows = await tx.select().from(tasks).where(eq(tasks.status, 'assigned'))
    for (const task of assignedRows) {
      if (isStaleAssigned(task.assignedAt, now)) {
        await tx
          .update(tasks)
          .set({ status: 'pending', accountId: null, assignedAt: null })
          .where(eq(tasks.id, task.id))
        await logActivity(tx as unknown as DbConnection, 'task_stale_recovered', { taskId: task.id })
      }
    }

    // 2. Active agent-commenting accounts only (dailyLimit set = Akun Threads, ADR-0009)
    const activeAccounts = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.status, 'active'), isNotNull(accounts.dailyLimit)))
    if (activeAccounts.length === 0) return []

    // 3. Usage today per account (atomic read-modify-write)
    const usageRows = await tx
      .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
      .from(postings)
      .where(gte(postings.postedAt, startOfTodayIso(now)))
      .groupBy(postings.accountId)
    const usedToday = new Map<string, number>(usageRows.map((r) => [r.accountId, Number(r.count)]))
    const usage: AccountUsage[] = activeAccounts.map((a) => ({
      id: a.id,
      dailyLimit: a.dailyLimit ?? 0, // where-clause guarantees non-null; 0 = never assign
      usedToday: usedToday.get(a.id) ?? 0,
    }))

    // 4. Assign pending tasks oldest-first. FOR UPDATE SKIP LOCKED makes two
    // concurrent polls serialize on the same rows instead of double-assigning;
    // collections with no postable (single_photo) items are skipped so the
    // agent never gets an empty album — carousel/reel assets never reach it.
    const pending = await tx
      .select({ task: tasks })
      .from(tasks)
      .innerJoin(collections, eq(tasks.collectionId, collections.id))
      .innerJoin(hunts, eq(tasks.huntId, hunts.id))
      .where(
        and(
          eq(tasks.status, 'pending'),
          eq(collections.status, 'active'),
          eq(hunts.status, 'new'),
          sql`EXISTS (
            SELECT 1 FROM ${collectionContents}
            INNER JOIN ${contents} ON ${contents.id} = ${collectionContents.contentId}
            WHERE ${collectionContents.collectionId} = ${tasks.collectionId} AND ${contents.jenis} = 'single_photo'
          )`,
        ),
      )
      .orderBy(asc(tasks.createdAt))
      .limit(limit)
      .for('update', { skipLocked: true })

    const payloads: AgentTaskPayload[] = []
    for (const row of pending) {
      const accountId = pickAccount(usage)
      if (!accountId) break
      const entry = usage.find((u) => u.id === accountId)
      if (entry) entry.usedToday += 1

      // Guarded write: only still-pending rows can flip to assigned.
      const updated = await tx
        .update(tasks)
        .set({ status: 'assigned', accountId, assignedAt: now.toISOString() })
        .where(and(eq(tasks.id, row.task.id), eq(tasks.status, 'pending')))
        .returning()
      if (updated.length === 0) continue

      payloads.push(await buildPayload(tx as unknown as DbConnection, row.task.id, row.task.huntId, row.task.collectionId, accountId))
    }

    if (payloads.length > 0) {
      await logActivity(tx as DbConnection, 'tasks_fetched', { count: payloads.length })
    }
    return payloads
  })
}

async function buildPayload(
  db: DbConnection,
  taskId: string,
  huntId: string,
  collectionId: string,
  accountId: string,
): Promise<AgentTaskPayload> {
  const hunt = (await db.select().from(hunts).where(eq(hunts.id, huntId)))[0]
  const collection = (await db.select().from(collections).where(eq(collections.id, collectionId)))[0]
  const account = (await db.select().from(accounts).where(eq(accounts.id, accountId)))[0]
  if (!hunt || !collection || !account) {
    throw new Error(`task ${taskId} references missing hunt/collection/account`)
  }
  // Featured-product rows ride along ordered AFTER the album position, so
  // grouping by photo keeps the FIRST row per photo as its primary product
  // (photo_products.position 1) — its links feed `{link}` and the top-level
  // affiliateLink. Payload shape is unchanged from the single-product era.
  const albumRows = await db
    .select({
      filename: contents.filename,
      productId: contentProducts.productId,
      shopeeLink: contentProducts.shopeeLink,
      tiktokLink: contentProducts.tiktokLink,
      productName: contentProducts.productName,
      brand: contentProducts.brand,
      albumPosition: collectionContents.position,
      productPosition: contentProducts.position,
    })
    .from(collectionContents)
    .innerJoin(contents, eq(collectionContents.contentId, contents.id))
    .leftJoin(contentProducts, eq(contentProducts.contentId, contents.id))
    .where(and(eq(collectionContents.collectionId, collectionId), eq(contents.jenis, 'single_photo')))
    .orderBy(asc(collectionContents.position), asc(contentProducts.position))

  const rowsByPhoto = new Map<string, Array<{
    filename: string
    productId: string | null
    shopeeLink: string | null
    tiktokLink: string | null
    productName: string | null
    brand: string | null
  }>>()
  for (const row of albumRows) {
    const list = rowsByPhoto.get(row.filename) ?? []
    list.push(row)
    rowsByPhoto.set(row.filename, list)
  }

  const primaries = [...rowsByPhoto.values()].map((rows) => rows[0])
  const productIds = [...new Set(primaries.map((p) => p.productId).filter((id): id is string => id !== null))]
  const liveLinks = await currentProductLinks(db, productIds)

  const payloadPhotos = primaries.map((p) => {
    const live = p.productId ? liveLinks.get(p.productId) : undefined
    // Live registered links win; the link-time snapshot is the fallback.
    const shopee = live?.shopee ?? p.shopeeLink ?? ''
    const tiktok = live ? live.tiktok : p.tiktokLink
    return {
      url: photoPublicUrl(p.filename),
      affiliateLink: shopee,
      tiktokAffiliateLink: tiktok,
      productName: p.productName ?? '',
      brand: p.brand ?? '',
    }
  })
  const firstLink = payloadPhotos[0]?.affiliateLink ?? ''

  return {
    taskId,
    postUrl: hunt.postUrl,
    authorUsername: hunt.authorUsername,
    photos: payloadPhotos,
    captionTemplate: collection.captionTemplate,
    caption: collection.captionTemplate.replaceAll('{link}', firstLink),
    affiliateLink: firstLink,
    accountUsername: account.username,
  }
}

/**
 * Live resolution per ADR-0003: for each product, per platform the registered
 * affiliate link wins over the direct catalog link. Photos linked to these
 * products pick this up at fetch time — no relink needed after link changes.
 */
async function currentProductLinks(db: DbConnection, productIds: string[]): Promise<Map<string, { shopee: string | null; tiktok: string | null }>> {
  if (productIds.length === 0) return new Map()
  const [productRows, linkRows] = await Promise.all([
    db.select({ id: products.id, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products).where(inArray(products.id, productIds)),
    db
      .select({ productId: productAffiliateLinks.productId, platform: productAffiliateLinks.platform, link: productAffiliateLinks.link })
      .from(productAffiliateLinks)
      .where(inArray(productAffiliateLinks.productId, productIds)),
  ])
  const byProductDirect = new Map(productRows.map((p) => [p.id, p]))
  const byProductAffiliate = new Map<string, Partial<Record<AffiliatePlatform, string>>>()
  for (const row of linkRows) {
    const entry = byProductAffiliate.get(row.productId) ?? {}
    entry[row.platform as AffiliatePlatform] = row.link
    byProductAffiliate.set(row.productId, entry)
  }
  const resolved = new Map<string, { shopee: string | null; tiktok: string | null }>()
  for (const id of productIds) {
    const direct = byProductDirect.get(id)
    const affiliate = byProductAffiliate.get(id) ?? {}
    resolved.set(id, {
      shopee: affiliate.shopee ?? direct?.shopeeLink ?? null,
      tiktok: affiliate.tiktok ?? direct?.tiktokLink ?? null,
    })
  }
  return resolved
}

/** The task if it exists and is currently assigned; null otherwise. */
export async function getAssignedTask(db: DbConnection, taskId: string) {
  const task = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
  if (!task || task.status !== 'assigned') return null
  return task
}

/** Agent confirms it started working on the task. Only valid when assigned.
 * Renewing assignedAt restarts the staleness clock so the sweep cannot
 * re-assign a task an agent is actively working on. */
export async function claimTask(db: DbConnection, taskId: string): Promise<boolean> {
  const task = await getAssignedTask(db, taskId)
  if (!task) return false
  await db
    .update(tasks)
    .set({ assignedAt: new Date().toISOString() })
    .where(eq(tasks.id, taskId))
  await logActivity(db, 'task_claimed', { taskId })
  return true
}

/** Agent reports a failure; the task will not be retried automatically. */
export async function failTask(db: DbConnection, taskId: string, reason: string): Promise<boolean> {
  const task = await getAssignedTask(db, taskId)
  if (!task) return false
  await db
    .update(tasks)
    .set({ status: 'failed', failureReason: reason, completedAt: new Date().toISOString() })
    .where(eq(tasks.id, taskId))
  await logActivity(db, 'post_failed', { taskId, reason })
  return true
}

/**
 * Store the filename of a blocker screenshot the agent uploaded for an
 * assigned task. The bytes themselves live in object storage (uploaded by the
 * route); here we only persist the reference. Only valid while the task is
 * still assigned — the agent uploads the screenshot BEFORE reporting failed.
 */
export async function attachFailureScreenshot(db: DbConnection, taskId: string, filename: string): Promise<boolean> {
  const task = await getAssignedTask(db, taskId)
  if (!task) return false
  await db.update(tasks).set({ failureScreenshot: filename }).where(eq(tasks.id, taskId))
  await logActivity(db, 'failure_screenshot_attached', { taskId, filename })
  return true
}
