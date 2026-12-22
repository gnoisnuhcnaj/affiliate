import type { DbConnection } from '@/db'
import {
  autoSchedulePublications,
  autoScheduleStages,
  contents,
  contentSlides,
  mobileDeviceExecutionLogs,
  products,
  productPhotos,
  tasks,
  tiktokCartJobs,
} from '@/db/schema'
import { safePhotoFilename } from './photos'
import type { StorageProbe } from './r2'

export interface MediaOrigin {
  table: string
  id: string
  field: string
  historical: boolean
}
export interface MediaReference { key: string; origin: MediaOrigin }
export interface InventoryWarning { table: string; id: string; reason: string }
export interface MediaInventory {
  objects: { key: string; valid: boolean; references: MediaOrigin[] }[]
  warnings: InventoryWarning[]
}

const PRIVATE_MOBILE_SCREENSHOT_KEY_RE =
  /^private\/mobile-screenshots\/[A-Za-z0-9_-]{1,200}\.(?:png|jpg|jpeg|webp)$/

export function buildMediaInventory(references: MediaReference[], warnings: InventoryWarning[] = []): MediaInventory {
  const byKey = new Map<string, MediaOrigin[]>()
  for (const reference of references) {
    const origins = byKey.get(reference.key) ?? []
    origins.push(reference.origin)
    byKey.set(reference.key, origins)
  }
  return {
    objects: [...byKey].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, origins]) => ({
      key,
      valid: (safePhotoFilename(key) || PRIVATE_MOBILE_SCREENSHOT_KEY_RE.test(key)) && key.trim().length > 0,
      references: origins,
    })),
    warnings,
  }
}

/** Project only references, never credentials or media bytes. No DB writes. */
export async function readMediaInventory(db: DbConnection): Promise<MediaInventory> {
  const [contentRows, slides, productRows, extraPhotos, screenshots, publications, stageSnapshots, cartJobShots, execLogShots] = await Promise.all([
    db.select({ id: contents.id, kind: contents.jenis, filename: contents.filename, video: contents.videoFilename }).from(contents),
    db.select({ id: contentSlides.id, filename: contentSlides.filename }).from(contentSlides),
    db.select({ id: products.id, filename: products.photoFilename }).from(products),
    db.select({ id: productPhotos.id, filename: productPhotos.filename }).from(productPhotos),
    db.select({ id: tasks.id, filename: tasks.failureScreenshot }).from(tasks),
    db.select({ id: autoSchedulePublications.id, snapshot: autoSchedulePublications.snapshot }).from(autoSchedulePublications),
    db.select({ id: autoScheduleStages.id, snapshot: autoScheduleStages.submissionSnapshot }).from(autoScheduleStages),
    db.select({ id: tiktokCartJobs.id, screenshot: tiktokCartJobs.failureScreenshotKey }).from(tiktokCartJobs),
    db.select({ id: mobileDeviceExecutionLogs.id, screenshot: mobileDeviceExecutionLogs.failureScreenshotKey }).from(mobileDeviceExecutionLogs),
  ])
  const refs: MediaReference[] = []
  const warnings: InventoryWarning[] = []
  const add = (table: string, id: string, field: string, key: string, historical = false) => {
    refs.push({ key, origin: { table, id, field, historical } })
  }
  for (const row of contentRows) {
    if (row.filename || row.kind !== 'reel') add('contents', row.id, 'filename', row.filename)
    if (row.video !== null) add('contents', row.id, 'video_filename', row.video)
    else if (row.kind === 'reel') warnings.push({ table: 'contents', id: row.id, reason: 'reel_video_reference_missing' })
  }
  for (const row of slides) add('content_slides', row.id, 'filename', row.filename)
  for (const row of productRows) add('products', row.id, 'photo_filename', row.filename)
  for (const row of extraPhotos) add('product_photos', row.id, 'filename', row.filename)
  for (const row of screenshots) if (row.filename !== null) add('tasks', row.id, 'failure_screenshot', row.filename)
  for (const row of publications) {
    if (row.snapshot === null) continue
    const snapshot: unknown = row.snapshot
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray((snapshot as { mediaKeys?: unknown }).mediaKeys)) {
      warnings.push({ table: 'auto_schedule_publications', id: row.id, reason: 'snapshot_media_keys_invalid' })
      continue
    }
    for (const [index, key] of ((snapshot as { mediaKeys: unknown[] }).mediaKeys).entries()) {
      if (typeof key !== 'string') {
        warnings.push({ table: 'auto_schedule_publications', id: row.id, reason: 'snapshot_media_key_invalid' })
        continue
      }
      add('auto_schedule_publications', row.id, `snapshot.mediaKeys[${index}]`, key, true)
    }
  }
  for (const row of stageSnapshots) {
    const key = row.snapshot?.lastFailureScreenshotKey
    if (typeof key === 'string' && key.length > 0) {
      add('auto_schedule_stages', row.id, 'submission_snapshot.lastFailureScreenshotKey', key)
    }
  }
  for (const row of cartJobShots) {
    if (row.screenshot) add('tiktok_cart_jobs', row.id, 'failure_screenshot_key', row.screenshot)
  }
  for (const row of execLogShots) {
    if (row.screenshot) add('mobile_device_execution_logs', row.id, 'failure_screenshot_key', row.screenshot, true)
  }
  return buildMediaInventory(refs, warnings)
}

export async function auditMediaPage(
  inventory: MediaInventory,
  options: { limit: number; cursor?: string },
  check: (key: string) => Promise<StorageProbe>,
) {
  const remaining = inventory.objects.filter((object) => options.cursor === undefined || object.key > options.cursor)
  const page = remaining.slice(0, Math.min(100, Math.max(1, options.limit)))
  const results: (MediaInventory['objects'][number] & (StorageProbe | { status: 'invalid' }))[] = []
  let next = 0
  // Three workers, rather than one Promise per object on an unbounded inventory.
  await Promise.all(Array.from({ length: Math.min(3, page.length) }, async () => {
    while (next < page.length) {
      const index = next++
      const object = page[index]!
      const probe = object.valid ? await check(object.key) : { status: 'invalid' as const }
      results[index] = { ...object, ...probe }
    }
  }))
  const summary = { available: 0, missing: 0, unverified: 0, invalid: 0 }
  for (const result of results) summary[result.status]++
  return {
    checkedAt: new Date().toISOString(), scope: 'configured_bucket_database_references', summaryScope: 'page',
    inventoryIsSnapshot: false, completeInventory: inventory.warnings.length === 0,
    totalObjects: inventory.objects.length, summary, results, warnings: inventory.warnings,
    nextCursor: remaining.length > page.length ? page.at(-1)?.key ?? null : null,
  }
}
