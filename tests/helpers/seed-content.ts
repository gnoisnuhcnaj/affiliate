import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, contentProducts, contentSlides, contents, hunts, tasks, type JenisType } from '@/db/schema'

type TestDb = Awaited<ReturnType<typeof import('./test-db')['createTestDb']>>

/** A postable Content: single_photo or carousel, with one primary product. */
export async function seedContent(
  db: TestDb,
  options: {
    jenis?: JenisType
    name?: string
    brand?: string
    shopeeLink?: string
    tiktokLink?: string | null
    /** Carousel slides 2..N; ignored for single_photo. */
    slideFilenames?: string[]
    uploadedAt?: string
  } = {},
): Promise<string> {
  const contentId = nanoid()
  const filename = `affiliate_content_${options.jenis ?? 'single_photo'}_${contentId}.jpg`
  await db.insert(contents).values({
    id: contentId,
    filename,
    jenis: options.jenis ?? 'single_photo',
    videoFilename: options.jenis === 'reel' ? 'video.mp4' : null,
    picName: 'Tester',
    uploadedAt: options.uploadedAt ?? '2026-08-01T00:00:00.000Z',
  })
  await db.insert(contentProducts).values({
    id: nanoid(),
    contentId,
    position: 1,
    productName: options.name ?? 'Serum Glowing',
    brand: options.brand ?? 'Livou',
    shopeeLink: options.shopeeLink ?? 'https://shopee.co.id/serum',
    tiktokLink: options.tiktokLink ?? null,
    affiliateLink: options.shopeeLink ?? 'https://shopee.co.id/serum',
  })
  for (const [index, slideFilename] of (options.slideFilenames ?? []).entries()) {
    await db.insert(contentSlides).values({
      id: nanoid(),
      contentId,
      filename: slideFilename,
      position: index + 2,
    })
  }
  return contentId
}

/** A product-less Content — eligible by jenis but never assigned (no link). */
export async function seedContentWithoutProducts(db: TestDb, jenis: JenisType = 'single_photo'): Promise<string> {
  const contentId = nanoid()
  await db.insert(contents).values({
    id: contentId,
    filename: `affiliate_content_${jenis}_${contentId}.jpg`,
    jenis,
    picName: 'Tester',
  })
  return contentId
}

export async function seedHunt(db: TestDb, huntedAt = '2026-08-01T00:00:00.000Z'): Promise<string> {
  const huntId = nanoid()
  await db.insert(hunts).values({
    id: huntId,
    postUrl: `https://threads.net/@x/post/${huntId}`,
    authorUsername: 'target.user',
    huntedAt,
  })
  return huntId
}

export async function seedAccount(db: TestDb, dailyLimit = 10): Promise<string> {
  const accountId = nanoid()
  await db.insert(accounts).values({
    id: accountId,
    username: `agent.${accountId.slice(0, 4)}`,
    dailyLimit,
    status: 'active',
  })
  return accountId
}

/** A pending task pointing at a Content — the unit the agent claims. */
export async function seedTask(
  db: TestDb,
  contentId: string,
  huntId: string,
  options: { status?: string; accountId?: string | null } = {},
): Promise<string> {
  const taskId = nanoid()
  await db.insert(tasks).values({
    id: taskId,
    contentId,
    huntId,
    status: options.status ?? 'pending',
    accountId: options.accountId ?? null,
  })
  return taskId
}

export type { DbConnection }
