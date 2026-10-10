import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { accounts, contents, contentSlides, products, productPhotos, hunts, tasks, autoSchedulePublications } from '@/db/schema'
import { readMediaInventory } from '@/lib/media-storage-audit'
import { sql } from 'drizzle-orm'

describe('database media reference inventory', () => {
  it('reports malformed historic references and an absent reel video without losing valid media', async () => {
    const db = await createTestDb()
    await db.insert(contents).values({ id: 'c', filename: '', jenis: 'reel' })
    await db.insert(autoSchedulePublications).values({ id: 'draft', contentId: 'c' })
    await db.execute(sql`update auto_schedule_publications set snapshot = '{"mediaKeys":["valid.jpg",7]}'::jsonb where id = 'draft'`)
    const inventory = await readMediaInventory(db)
    expect(inventory.objects.map((object) => object.key)).toEqual(['valid.jpg'])
    expect(inventory.warnings.map((warning) => warning.reason).sort()).toEqual(['reel_video_reference_missing', 'snapshot_media_key_invalid'])
  })

  it('covers covers, video, slides, extra product photos, screenshots, and historical snapshots', async () => {
    const db = await createTestDb()
    await db.insert(contents).values([
      { id: 'photo', filename: 'cover.jpg', jenis: 'carousel' },
      { id: 'reel', filename: '', jenis: 'reel', videoFilename: 'reel.mp4' },
    ])
    await db.insert(contentSlides).values({ id: 's', contentId: 'photo', filename: 'slide.mp4', position: 2 })
    await db.insert(products).values({ id: 'p', brand: 'Brand', name: 'Product', photoFilename: 'product.jpg', shopeeLink: 'https://shopee.ee/p', picName: 'PIC' })
    await db.insert(productPhotos).values({ id: 'extra', productId: 'p', filename: 'extra.jpg', position: 2 })
    await db.insert(accounts).values({ id: 'a', platform: 'threads', username: 'audit' })
    await db.insert(hunts).values({ id: 'h', postUrl: 'https://threads.net/post/h', authorUsername: 'target' })
    await db.insert(tasks).values({ id: 't', huntId: 'h', contentId: 'photo', failureScreenshot: 'screenshot.png' })
    await db.insert(autoSchedulePublications).values({ id: 'draft', contentId: 'photo', snapshot: { caption: '', commentText: '', products: [], mediaKeys: ['old.jpg', 'cover.jpg'], revision: 1 } })
    const inventory = await readMediaInventory(db)
    expect(inventory.objects.map((item) => item.key)).toEqual(['cover.jpg', 'extra.jpg', 'old.jpg', 'product.jpg', 'reel.mp4', 'screenshot.png', 'slide.mp4'])
    expect(inventory.objects.find((item) => item.key === 'cover.jpg')?.references).toHaveLength(2)
    expect(inventory.objects.find((item) => item.key === 'old.jpg')?.references[0]?.historical).toBe(true)
    expect(inventory.warnings).toEqual([])
  })
})
