import { describe, expect, it } from 'vitest'
import { buildWorkspaceRows, platformChipState, type GroupableContentLike, type GroupableRow } from '@/lib/workspace-rows'
import type { PublishedUpload } from '@/lib/queue-build'

/**
 * The Workspace's left panel is a pure function of data that already exists, so
 * it can be tested without a database, without HTTP, and without a DOM.
 *
 * It answers "what is the state of this Content on EVERY platform?" — so a
 * Content with nothing queued is still a row, and a platform with no queue row
 * is still a chip.
 */

const content = (partial: Partial<GroupableContentLike> = {}): GroupableContentLike => ({
  id: partial.id ?? 'c1',
  contentCode: partial.contentCode ?? '001-S',
  filename: partial.filename ?? 'cover.jpg',
  videoFilename: partial.videoFilename ?? null,
  slideFilenames: partial.slideFilenames ?? [],
  picName: partial.picName ?? null,
  publishedUploads: partial.publishedUploads ?? [],
  // Only forwarded when the test sets them: the default path must prove the
  // jenis can be derived from the media alone.
  ...(partial.jenis !== undefined ? { jenis: partial.jenis } : {}),
  ...(partial.primaryProductName !== undefined ? { primaryProductName: partial.primaryProductName } : {}),
  ...(partial.primaryBrand !== undefined ? { primaryBrand: partial.primaryBrand } : {}),
  ...(partial.products !== undefined ? { products: partial.products } : {}),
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

const upload = (partial: Partial<PublishedUpload> = {}): PublishedUpload => ({
  platform: partial.platform ?? 'threads',
  accountUsername: partial.accountUsername ?? 'livougroup',
  accountArchived: partial.accountArchived ?? false,
  uploadedAt: partial.uploadedAt ?? '2026-09-12',
  linkUpload: partial.linkUpload ?? 'https://example.com/p/1',
})

describe('buildWorkspaceRows', () => {
  it('keeps a Content that has no queue rows at all', () => {
    // The whole point of the Workspace list: a Content that owes nothing is
    // still something the operator can open and work on.
    const rows = buildWorkspaceRows([content()], [])

    expect(rows).toHaveLength(1)
    expect(rows[0]?.contentId).toBe('c1')
  })

  it('reads a platform that is already published, but has no queue row, as completed', () => {
    // The distinction the queue view cannot make: `buildQueue` skips a platform
    // that already has an Unggahan, so the row list alone reads as "nothing
    // queued" — which is true, but hides that the work is DONE.
    const rows = buildWorkspaceRows(
      [content({ publishedUploads: [upload({ platform: 'threads' })] })],
      [],
    )

    expect(platformChipState(rows[0]!, 'threads')).toBe('completed')
  })

  it('names the missing Akun when a platform has no row, no Unggahan, and no account', () => {
    // The two failure shapes used to collapse into one `no-queue` state that
    // said neither "post it" nor "register one". `no-account` names the second,
    // and the fix for it is the opposite of the first (2026-09-26).
    const rows = buildWorkspaceRows([content()], [])

    expect(platformChipState(rows[0]!, 'threads')).toBe('no-account')
  })

  it('says waiting — not no-account — when the Akun exists but the post has not gone out', () => {
    const rows = buildWorkspaceRows([content()], [], { c1: { threads: true, shopee: true, facebook: true } })

    expect(platformChipState(rows[0]!, 'threads')).toBe('waiting')
  })

  it('tells the two apart on the same Content: Threads has an Akun, Facebook does not', () => {
    const rows = buildWorkspaceRows([content()], [], { c1: { threads: true } })

    expect(platformChipState(rows[0]!, 'threads')).toBe('waiting')
    expect(platformChipState(rows[0]!, 'facebook')).toBe('no-account')
  })

  it('maps a queue row onto its own status', () => {
    const rows = buildWorkspaceRows(
      [content()],
      [
        row({ id: 'r1', platform: 'threads', status: 'pending' }),
        row({ id: 'r2', platform: 'shopee', status: 'failed' }),
      ],
    )

    expect(platformChipState(rows[0]!, 'threads')).toBe('pending')
    expect(platformChipState(rows[0]!, 'shopee')).toBe('failed')
  })

  it('lets a live queue row outrank an older Unggahan for the same platform', () => {
    // A Content can be reposted: an Unggahan exists AND a fresh row is queued.
    // The row is the live work, so it is what the chip must report.
    const rows = buildWorkspaceRows(
      [content({ publishedUploads: [upload({ platform: 'threads' })] })],
      [row({ platform: 'threads', status: 'progress' })],
    )

    expect(platformChipState(rows[0]!, 'threads')).toBe('progress')
  })

  it('lists every platform in the project order, including ones that owe nothing', () => {
    // A chip column that changed shape per Content would move every other
    // column; the eye learns the layout once.
    const rows = buildWorkspaceRows([content()], [])

    expect(rows[0]?.chips.map((c) => c.platform)).toEqual(['tiktok', 'shopee', 'instagram', 'threads', 'facebook'])
  })

  it('carries all-platform availability in the initial payload without inventing a TikTok account', () => {
    const availability = { tiktok: false, shopee: false, instagram: false, threads: true, facebook: false }
    const [workspace] = buildWorkspaceRows([content()], [], { c1: availability })
    expect(workspace?.platformAccounts).toEqual(availability)
    expect(platformChipState(workspace!, 'tiktok')).toBe('no-account')
    expect(platformChipState(workspace!, 'threads')).toBe('waiting')
  })

  it('reports TikTok waiting only when that platform actually has a matching account', () => {
    const [workspace] = buildWorkspaceRows([content()], [], { c1: { tiktok: true } })
    expect(platformChipState(workspace!, 'tiktok')).toBe('waiting')
  })

  it('reads the source platform as no-account when the Content has no TikTok Unggahan', () => {
    // The Workspace lists the whole library, so it can hold a Content that was
    // never out on TikTok — which the queue view could never show. Claiming
    // that Content is "completed" on the source platform would be a lie.
    const rows = buildWorkspaceRows([content()], [])

    expect(platformChipState(rows[0]!, 'tiktok')).toBe('no-account')
  })

  it('reads the source platform as completed once its Unggahan exists', () => {
    const rows = buildWorkspaceRows(
      [content({ publishedUploads: [upload({ platform: 'tiktok' })] })],
      [],
    )

    expect(platformChipState(rows[0]!, 'tiktok')).toBe('completed')
  })

  it('preserves the order it is handed, so the list does not reshuffle', () => {
    // Newest-first comes from the caller's query. Re-sorting here — by status,
    // say — would make items jump position while the operator is scrolling.
    const rows = buildWorkspaceRows(
      [content({ id: 'c1' }), content({ id: 'c2' }), content({ id: 'c3' })],
      [],
    )

    expect(rows.map((r) => r.contentId)).toEqual(['c1', 'c2', 'c3'])
  })

  it('carries a row that belongs to no listed Content nowhere', () => {
    // Same rule as grouping: an orphan row must not invent a group.
    const rows = buildWorkspaceRows([content({ id: 'c1' })], [row({ contentId: 'c-hilang' })])

    expect(rows).toHaveLength(1)
    expect(rows[0]?.rows).toEqual([])
  })

  it('reports an unknown platform as no-account rather than throwing', () => {
    // A platform outside the fixed order has no chip. Answering instead of
    // throwing keeps a future platform from crashing the list before anyone
    // has decided where its column goes.
    const rows = buildWorkspaceRows([content()], [])

    expect(platformChipState(rows[0]!, 'bluesky')).toBe('no-account')
  })

  it('carries the PIC name through, and reports a missing one as null', () => {
    // The card shows the name beside the code; "unknown" and "nobody recorded"
    // both render as no name, so null is the honest value rather than ''.
    expect(buildWorkspaceRows([content({ picName: 'Budi' })], [])[0]?.picName).toBe('Budi')
    expect(buildWorkspaceRows([content()], [])[0]?.picName).toBeNull()
  })

  it('carries the jenis and the primary product through to the row', () => {
    // The centre pane shows the product under the photo and branches on jenis,
    // so both have to survive the shaping — not be re-derived by the component.
    const rows = buildWorkspaceRows(
      [content({ jenis: 'carousel', primaryProductName: 'Aluna Top', primaryBrand: 'livou' })],
      [],
    )

    expect(rows[0]?.jenis).toBe('carousel')
    expect(rows[0]?.primaryProductName).toBe('Aluna Top')
    expect(rows[0]?.primaryBrand).toBe('livou')
  })

  it('derives the jenis when the caller does not supply one', () => {
    // Callers that only have media keys (the grouping path) must still get a
    // usable jenis rather than undefined.
    expect(buildWorkspaceRows([content({ videoFilename: 'v.mp4', filename: '' })], [])[0]?.jenis).toBe('reel')
    expect(buildWorkspaceRows([content({ slideFilenames: ['s2.jpg'] })], [])[0]?.jenis).toBe('carousel')
    expect(buildWorkspaceRows([content()], [])[0]?.jenis).toBe('single_photo')
  })
})

/**
 * The backlog mark the left panel draws, read off the row rather than a second
 * query. The rule itself is tested in `tests/queue-build.test.ts`; these pin
 * that the row carries it.
 */
describe('buildWorkspaceRows backlog flag', () => {
  it('marks a Content that has a product but never went out on TikTok', () => {
    const rows = buildWorkspaceRows([content({ primaryProductName: 'Serum Glowing' })], [])
    expect(rows[0]?.backlog).toBe(true)
  })

  it('does not mark a Content whose TikTok publication exists', () => {
    const rows = buildWorkspaceRows(
      [content({ primaryProductName: 'Serum Glowing', publishedUploads: [upload({ platform: 'tiktok' })] })],
      [],
    )
    expect(rows[0]?.backlog).toBe(false)
  })

  it('does not mark a Content with no product — it cannot be marketed anyway', () => {
    // The default helper leaves primaryProductName unset, which is the empty
    // string the rule reads as "no product".
    expect(buildWorkspaceRows([content()], [])[0]?.backlog).toBe(false)
  })
})

/**
 * The full product list, which the Edit tab replaces wholesale through
 * `PATCH productIds` (ADR-0008). Carrying only the PRIMARY left that table
 * empty — a Content with products read as "none chosen" (measured 2026-09-21).
 */
describe('buildWorkspaceRows products', () => {
  it('carries EVERY featured product, not just the primary', () => {
    const rows = buildWorkspaceRows(
      [
        content({
          primaryProductName: 'Aluna Top',
          primaryBrand: 'livou',
          products: [
            { id: 'p1', productName: 'Aluna Top', brand: 'livou', shopeeLink: 'https://s/1', tiktokLink: null },
            { id: 'p2', productName: 'Serum Glowing', brand: 'livou', shopeeLink: 'https://s/2', tiktokLink: 'https://t/2' },
          ],
        }),
      ],
      [],
    )

    expect(rows[0]?.products).toHaveLength(2)
    expect(rows[0]?.products[0]?.id).toBe('p1')
    expect(rows[0]?.products[1]?.productName).toBe('Serum Glowing')
  })

  it('reports no products as an empty list, not undefined', () => {
    // The Edit tab calls `.map()` on this; undefined would throw where an empty
    // list simply means "this Content has no products".
    expect(buildWorkspaceRows([content()], [])[0]?.products).toEqual([])
  })
})
