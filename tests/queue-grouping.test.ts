import { describe, expect, it } from 'vitest'
import { groupQueueByContent, needsAction, STATUS_ORDER, type GroupableRow, type GroupableContent } from '@/lib/queue-grouping'

/**
 * Grouping is a pure function so it can be tested without a database, without
 * HTTP, and without a DOM — the same seam `lib/auto-schedule.ts` uses.
 */

const content = (partial: Partial<GroupableContent> = {}): GroupableContent => ({
  id: partial.id ?? 'c1',
  contentCode: partial.contentCode ?? '001-S',
  filename: partial.filename ?? 'cover.jpg',
  videoFilename: partial.videoFilename ?? null,
  slideFilenames: partial.slideFilenames ?? [],
  // Passed through rather than defaulted to a name: most tests are about
  // grouping, not attribution, and a default would make every one of them
  // assert a PIC nobody asked for.
  picName: partial.picName ?? null,
  // Empty by default — a Content with nothing published yet.
  publishedUploads: partial.publishedUploads ?? [],
})

const row = (partial: Partial<GroupableRow> = {}): GroupableRow => ({
  id: partial.id ?? 'r1',
  contentId: partial.contentId ?? 'c1',
  platform: partial.platform ?? 'threads',
  accountId: partial.accountId ?? 'a1',
  caption: partial.caption ?? 'caption',
  productIds: partial.productIds ?? [],
  scheduledFor: partial.scheduledFor ?? '2026-09-06',
  status: partial.status ?? 'pending',
  externalPostId: partial.externalPostId ?? null,
  publishedUrl: partial.publishedUrl ?? null,
  failureReason: partial.failureReason ?? null,
  unggahanId: partial.unggahanId ?? null,
})

describe('groupQueueByContent', () => {
  it('puts every row of one Content under that Content', () => {
    const groups = groupQueueByContent([content()], [
      row({ id: 'r1', platform: 'threads' }),
      row({ id: 'r2', platform: 'shopee' }),
    ])

    expect(groups).toHaveLength(1)
    // Sorted by the fixed platform order, not by the order handed in.
    expect(groups[0]?.rows.map((r) => r.platform)).toEqual(['shopee', 'threads'])
  })

  it('keeps two Contents apart even when both lack a content code', () => {
    const groups = groupQueueByContent(
      [content({ id: 'c1', contentCode: null }), content({ id: 'c2', contentCode: null })],
      [row({ id: 'r1', contentId: 'c1' }), row({ id: 'r2', contentId: 'c2' })],
    )

    // Grouping by contentCode would merge these; grouping by id must not.
    expect(groups).toHaveLength(2)
  })

  it('uses the video key for a reel, whose photo column is empty', () => {
    const groups = groupQueueByContent(
      [content({ filename: '', videoFilename: 'vid.mp4' })],
      [row()],
    )

    expect(groups[0]?.previewFilename).toBe('vid.mp4')
  })

  it('leaves the preview empty when the Content has no media at all', () => {
    const groups = groupQueueByContent([content({ filename: '', videoFilename: null })], [row()])

    expect(groups[0]?.previewFilename).toBe('')
  })

  it('puts the cover first, then the carousel slides in order', () => {
    // The preview pane shows these as a carousel, so the order is what the
    // viewer will flip through — cover is slide 1 by definition.
    const groups = groupQueueByContent(
      [content({ filename: 'cover.jpg', slideFilenames: ['s2.jpg', 's3.jpg'] })],
      [row()],
    )

    expect(groups[0]?.mediaFilenames).toEqual(['cover.jpg', 's2.jpg', 's3.jpg'])
  })

  it('gives a single photo one slide, not a carousel', () => {
    const groups = groupQueueByContent([content({ filename: 'cover.jpg' })], [row()])

    expect(groups[0]?.mediaFilenames).toEqual(['cover.jpg'])
  })

  it('gives a reel its video alone — slides never accompany a video cover', () => {
    const groups = groupQueueByContent(
      [content({ filename: '', videoFilename: 'vid.mp4', slideFilenames: ['s2.jpg'] })],
      [row()],
    )

    expect(groups[0]?.mediaFilenames).toEqual(['vid.mp4'])
  })

  it('lays rows out in a fixed platform order so every card reads the same', () => {
    // Same three platforms, deliberately handed over in a different order than
    // they should come out — the point is that the sort, not the input, decides.
    const groups = groupQueueByContent([content()], [
      row({ id: 'r1', platform: 'facebook' }),
      row({ id: 'r2', platform: 'threads' }),
      row({ id: 'r3', platform: 'shopee' }),
    ])

    expect(groups[0]?.rows.map((r) => r.platform)).toEqual(['shopee', 'threads', 'facebook'])
  })

  it('keeps the platform order even when statuses differ across cards', () => {
    // The bug this fixes: status-sorted rows moved the columns around, so one
    // card led with Shopee and another with Threads.
    const groups = groupQueueByContent(
      [content({ id: 'c1' }), content({ id: 'c2' })],
      [
        row({ id: 'r1', contentId: 'c1', platform: 'shopee', status: 'completed' }),
        row({ id: 'r2', contentId: 'c1', platform: 'threads', status: 'pending' }),
        row({ id: 'r3', contentId: 'c2', platform: 'shopee', status: 'pending' }),
        row({ id: 'r4', contentId: 'c2', platform: 'threads', status: 'completed' }),
      ],
    )

    expect(groups[0]?.rows.map((r) => r.platform)).toEqual(['shopee', 'threads'])
    expect(groups[1]?.rows.map((r) => r.platform)).toEqual(['shopee', 'threads'])
  })

  it('sorts an unseen platform last, after the known ones', () => {
    const groups = groupQueueByContent([content()], [
      row({ id: 'r1', platform: 'bluesky' }),
      row({ id: 'r2', platform: 'shopee' }),
    ])

    expect(groups[0]?.rows.map((r) => r.platform)).toEqual(['shopee', 'bluesky'])
  })

  it('breaks a same-platform tie by status, needing action first', () => {
    const groups = groupQueueByContent([content()], [
      row({ id: 'r1', platform: 'threads', status: 'completed' }),
      row({ id: 'r2', platform: 'threads', status: 'failed' }),
    ])

    expect(groups[0]?.rows.map((r) => r.status)).toEqual(['failed', 'completed'])
  })

  it('orders statuses within one platform by need for action', () => {
    const groups = groupQueueByContent([content()], [
      row({ id: 'r1', status: 'completed' }),
      row({ id: 'r2', status: 'progress' }),
      row({ id: 'r3', status: 'failed' }),
      row({ id: 'r4', status: 'pending' }),
    ])

    expect(groups[0]?.rows.map((r) => r.status)).toEqual(['failed', 'pending', 'progress', 'completed'])
  })

  it('drops rows whose Content is not in the list rather than inventing a group', () => {
    const groups = groupQueueByContent([content({ id: 'c1' })], [row({ contentId: 'c-hilang' })])

    expect(groups).toEqual([])
  })

  it('carries the product list, engine post id, and Unggahan id through to the client', () => {
    const groups = groupQueueByContent([content()], [
      row({ productIds: ['p1', 'p2'], externalPostId: 'post-1', unggahanId: 'u1' }),
    ])

    expect(groups[0]?.rows[0]?.productIds).toEqual(['p1', 'p2'])
    expect(groups[0]?.rows[0]?.externalPostId).toBe('post-1')
    expect(groups[0]?.rows[0]?.unggahanId).toBe('u1')
  })

  it('returns no group for a Content with no queue rows', () => {
    expect(groupQueueByContent([content()], [])).toEqual([])
  })

  it('carries the PIC name through to the group', () => {
    const groups = groupQueueByContent([content({ picName: 'Budi' })], [row()])

    expect(groups[0]?.picName).toBe('Budi')
  })

  it('reports a missing PIC as null, not as an empty name', () => {
    // The card renders both as an em dash, but only one of them is a value the
    // caller can distinguish from "recorded, and genuinely blank".
    expect(groupQueueByContent([content()], [row()])[0]?.picName).toBeNull()
  })

  it('carries the published uploads through to the group', () => {
    // This is what lets a row with no queue show WHO posted it and WHEN,
    // instead of going blank — and what tells "already out there" apart from
    // "no account to post from".
    const upload = {
      platform: 'facebook',
      accountUsername: 'livougroup',
      accountArchived: false,
      uploadedAt: '2026-09-12',
      linkUpload: 'https://facebook.com/p/1',
    }
    const groups = groupQueueByContent([content({ publishedUploads: [upload] })], [row()])

    expect(groups[0]?.publishedUploads).toEqual([upload])
  })

  it('reports no published uploads as an empty list, not undefined', () => {
    // The panel calls `.find()` on this; undefined would throw where an empty
    // list simply answers "not published anywhere yet".
    expect(groupQueueByContent([content()], [row()])[0]?.publishedUploads).toEqual([])
  })

  it('still drops an ordinary Content with no rows', () => {
    // A Content that owes nothing stays out of the queue view.
    expect(groupQueueByContent([content()], [])).toEqual([])
  })

  it('treats pending and failed as needing action, but not progress', () => {
    // Shared with the client filter, so the two cannot drift apart.
    expect(needsAction('pending')).toBe(true)
    expect(needsAction('failed')).toBe(true)
    expect(needsAction('progress')).toBe(false)
    expect(needsAction('completed')).toBe(false)
  })

  it('orders failed before pending before progress before completed', () => {
    expect(STATUS_ORDER.failed).toBeLessThan(STATUS_ORDER.pending)
    expect(STATUS_ORDER.pending).toBeLessThan(STATUS_ORDER.progress)
    expect(STATUS_ORDER.progress).toBeLessThan(STATUS_ORDER.completed)
  })
})
