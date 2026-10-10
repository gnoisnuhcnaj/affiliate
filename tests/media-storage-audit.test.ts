import { describe, expect, it, vi } from 'vitest'
import { buildMediaInventory, auditMediaPage, type MediaReference } from '@/lib/media-storage-audit'

const ref = (key: string, id: string, historical = false): MediaReference => ({ key, origin: { table: historical ? 'auto_schedule_publications' : 'contents', id, field: historical ? 'snapshot.mediaKeys' : 'filename', historical } })

describe('media object inventory', () => {
  it('deduplicates keys without losing current or historical origins', () => {
    const inventory = buildMediaInventory([ref('photo.jpg', 'c1'), ref('photo.jpg', 'c2'), ref('photo.jpg', 'draft', true), ref('../unsafe.jpg', 'c3')])
    expect(inventory.objects).toHaveLength(2)
    expect(inventory.objects.find((item) => item.key === 'photo.jpg')?.references).toHaveLength(3)
    expect(inventory.objects.find((item) => item.key === '../unsafe.jpg')?.valid).toBe(false)
  })

  it('reports required empty keys as invalid rather than silently discarding them', () => {
    const inventory = buildMediaInventory([ref('', 'broken')])
    expect(inventory.objects[0]).toMatchObject({ key: '', valid: false })
  })
})

describe('read-only paged media checks', () => {
  it('checks unique valid keys once, skips invalid names, and keeps failures unverified', async () => {
    const inventory = buildMediaInventory([ref('ok.jpg', 'c1'), ref('ok.jpg', 'c2'), ref('missing.mp4', 'c3'), ref('denied.jpg', 'c4'), ref('../bad', 'c5')])
    const check = vi.fn(async (key: string) => key === 'ok.jpg' ? { status: 'available' as const } : key === 'missing.mp4' ? { status: 'missing' as const } : { status: 'unverified' as const, reason: 'access_denied' as const })
    const result = await auditMediaPage(inventory, { limit: 100 }, check)
    expect(check).toHaveBeenCalledTimes(3)
    expect(result.summary).toEqual({ available: 1, missing: 1, unverified: 1, invalid: 1 })
    expect(result.nextCursor).toBeNull()
  })

  it('uses stable keyset pages and counts only the page that was checked', async () => {
    const inventory = buildMediaInventory(['c.jpg', 'a.jpg', 'b.jpg'].map((key) => ref(key, key)))
    const check = vi.fn(async () => ({ status: 'available' as const }))
    const first = await auditMediaPage(inventory, { limit: 2 }, check)
    expect(first.results.map((item) => item.key)).toEqual(['a.jpg', 'b.jpg'])
    expect(first.summary.available).toBe(2)
    expect(first.totalObjects).toBe(3)
    const second = await auditMediaPage(inventory, { limit: 2, cursor: first.nextCursor! }, check)
    expect(second.results.map((item) => item.key)).toEqual(['c.jpg'])
    expect(second.nextCursor).toBeNull()
  })

  it('limits simultaneous object checks to three', async () => {
    const inventory = buildMediaInventory(Array.from({ length: 10 }, (_, i) => ref(`${i}.jpg`, `${i}`)))
    let active = 0
    let peak = 0
    await auditMediaPage(inventory, { limit: 100 }, async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active--
      return { status: 'available' }
    })
    expect(peak).toBe(3)
  })
})
