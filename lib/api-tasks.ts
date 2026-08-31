import { and, asc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import {
  accounts,
  hunts,
  contentProducts,
  contentSlides,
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
import { getCaptionTemplate, renderCaption } from './settings'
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
  /** Ready-to-copy caption: the global template with {produk}/{link} substituted. Rendered fresh on every fetch. */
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
    // concurrent polls serialize on the same rows instead of double-assigning.
    // Tasks must point at a postable Content (single_photo/carousel) that has
    // at least one product — otherwise the agent would get no photo or no
    // affiliate link. Reel assets and legacy null-contentId tasks never match
    // (inner join), so they stay pending instead of being assigned.
    const pending = await tx
      .select({ task: tasks })
      .from(tasks)
      .innerJoin(contents, eq(tasks.contentId, contents.id))
      .innerJoin(hunts, eq(tasks.huntId, hunts.id))
      .where(
        and(
          eq(tasks.status, 'pending'),
          eq(hunts.status, 'new'),
          sql`${contents.jenis} IN ('single_photo', 'carousel')`,
          sql`EXISTS (
            SELECT 1 FROM ${contentProducts} WHERE ${contentProducts.contentId} = ${tasks.contentId}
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

      payloads.push(await buildPayload(tx as unknown as DbConnection, row.task.id, row.task.huntId, row.task.contentId, accountId))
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
  contentId: string | null,
  accountId: string,
): Promise<AgentTaskPayload> {
  // The three lookups only need their own id, so they run together instead of
  // queueing three round-trips on the agent's hot path (every task fetch).
  const [huntRows, contentRows, accountRows] = await Promise.all([
    db.select().from(hunts).where(eq(hunts.id, huntId)),
    contentId ? db.select().from(contents).where(eq(contents.id, contentId)) : Promise.resolve([]),
    db.select().from(accounts).where(eq(accounts.id, accountId)),
  ])
  const hunt = huntRows[0]
  const content = contentId ? contentRows[0] : undefined
  const account = accountRows[0]
  if (!hunt || !content || !account) {
    throw new Error(`task ${taskId} references missing hunt/content/account`)
  }

  // Products in position order: position 1 is the PRIMARY product — its links
  // feed `{link}` and the top-level affiliateLink (ADR-0008).
  const productRows = await db
    .select({
      productId: contentProducts.productId,
      shopeeLink: contentProducts.shopeeLink,
      tiktokLink: contentProducts.tiktokLink,
      productName: contentProducts.productName,
      brand: contentProducts.brand,
    })
    .from(contentProducts)
    .where(eq(contentProducts.contentId, content.id))
    .orderBy(asc(contentProducts.position))

  const productIds = [...new Set(productRows.map((p) => p.productId).filter((id): id is string => id !== null))]
  const liveLinks = await currentProductLinks(db, productIds)
  // Live registered links win; the link-time snapshot is the fallback (ADR-0003).
  const resolved = productRows.map((p) => {
    const live = p.productId ? liveLinks.get(p.productId) : undefined
    return {
      affiliateLink: live?.shopee ?? p.shopeeLink ?? '',
      tiktokAffiliateLink: live ? live.tiktok : p.tiktokLink,
      productName: p.productName,
      brand: p.brand,
    }
  })
  const primary = resolved[0] ?? { affiliateLink: '', tiktokAffiliateLink: null, productName: '', brand: '' }

  // Filenames: single_photo is just the asset; carousel is the cover
  // (contents.filename) followed by slides 2..N in position order.
  let filenames = [content.filename]
  if (content.jenis === 'carousel') {
    const slides = await db
      .select({ filename: contentSlides.filename })
      .from(contentSlides)
      .where(eq(contentSlides.contentId, content.id))
      .orderBy(asc(contentSlides.position))
    filenames = [content.filename, ...slides.map((s) => s.filename)]
  }

  // Zip slide position to product position (slide 1 ↔ product 1); slides past
  // the product count fall back to the primary product so every photo still
  // carries a valid affiliate link.
  const payloadPhotos = filenames.map((filename, index) => {
    const product = resolved[index] ?? primary
    return {
      url: photoPublicUrl(filename),
      affiliateLink: product.affiliateLink,
      tiktokAffiliateLink: product.tiktokAffiliateLink,
      productName: product.productName,
      brand: product.brand,
    }
  })

  const firstLink = primary.affiliateLink
  const captionTemplate = await getCaptionTemplate(db)
  const caption = renderCaption(captionTemplate, resolved.map((p) => p.productName), firstLink)

  return {
    taskId,
    postUrl: hunt.postUrl,
    authorUsername: hunt.authorUsername,
    photos: payloadPhotos,
    captionTemplate,
    caption,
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
