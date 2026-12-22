import { normalizeUsername, PLATFORM_CHIP_ORDER } from './auto-schedule'
import type { AccountDeviceSlotSummary } from './device-slot-types'
import type { QueueRowRecord } from './api-auto-schedule'
import { needsTiktokBackfill, type PublishedUpload } from './queue-build'
import type { WorkspaceProductRef } from './workspace-library'
import type { ContentItem } from '@/components/content-grid'

/**
 * The Workspace's left panel, as a pure function.
 *
 * It answers "what is the state of this Content on EVERY platform?" — so a
 * Content with nothing queued is still a row, and a platform with no queue row
 * is still a chip. (The queue view's own grouping, which answered "what work is
 * queued?" and dropped everything else, lived in `lib/queue-grouping.ts` until
 * the /auto-schedule page was removed.)
 *
 * What a chip says is the other half. A platform with no row could be already
 * published or simply have no account, and only the Unggahan tells them apart —
 * the same distinction the right panel makes, now available to the list.
 *
 * Pure and pure on purpose: the test run is `node` over `tests/**\/*.test.ts`,
 * so rules that only live inside a client component cannot be tested at all in
 * this repo.
 */

/** A queue row, widened: the client needs everything the row stores. */
export type GroupableRow = QueueRowRecord

/** The Content fields this module reads. */
export interface GroupableContent {
  id: string
  contentCode: string | null
  /** Cover image key — empty for a reel. */
  filename: string
  /** Video key, set only for a reel. */
  videoFilename: string | null
  /** Carousel slides 2..N in playback order. Empty for a single photo or reel. */
  slideFilenames?: string[]
  /** PIC display name, resolved live from the team roster by the caller. */
  picName?: string | null
  /** Platforms this Content already has an Unggahan for — see `WorkspaceRow`. */
  publishedUploads?: PublishedUpload[]
}

/**
 * What one platform chip says about a Content.
 *
 * The four states that describe WORK, plus two that describe why there is none:
 * `waiting` (an Akun exists, the post has not gone out) and `no-account` (nobody
 * has registered an Akun for this identity on this platform). Those two used to
 * collapse into one `no-queue` state, which read as "no work queued" and told
 * the operator nothing about which of the two fixes it — see `resolveChipState`.
 */
export type ChipState =
  | 'completed'
  | 'pending'
  | 'progress'
  | 'failed'
  | 'waiting'
  | 'auto-ig'
  | 'no-account'

export interface IdentityCrossPostSetting {
  instagramToFacebook: boolean
  instagramToThreads: boolean
}

export function isPlatformAutoCrossPosted(
  platform: string,
  setting: IdentityCrossPostSetting | null | undefined,
): boolean {
  if (!setting) return false
  if (platform === 'facebook') return setting.instagramToFacebook === true
  if (platform === 'threads') return setting.instagramToThreads === true
  return false
}

export interface WorkspacePlatformChip {
  platform: string
  state: ChipState
  /** The queue row behind this chip, when one exists. */
  row: GroupableRow | null
  /** The Unggahan already out on this platform, when one exists. */
  upload: PublishedUpload | null
}

export interface WorkspaceRow {
  contentId: string
  contentCode: string | null
  picName: string | null
  /**
   * The handle this Content posts as on every platform (2026-09-26).
   *
   * Null until one is chosen; the platform chips then report "no account"
   * everywhere, which is the honest state — there is no name to look up yet.
   */
  accountUsername: string | null
  /** The Content's jenis — 'single_photo' | 'carousel' | 'reel'. */
  jenis: string
  /** Media key for the card preview — the video for a reel, else the cover. */
  previewFilename: string
  /** Every media key in playback order: cover (or video) first, then slides. */
  mediaFilenames: string[]
  publishedUploads: PublishedUpload[]
  /**
   * The Content still owes a TikTok publication, so it cannot be copied to any
   * platform yet (see `needsTiktokBackfill`).
   *
   * The "Isi TikTok" mark that used to read this was removed on 2026-09-26:
   * the TikTok row in the right panel carries the Post button that records it,
   * and the `tiktok` chip now reads "Tidak ada akun" — so the state was marked
   * twice, and the card's own button was a second, faster way into the same
   * dialog. Kept on the row because the chips are derived from the same
   * underlying rule, and a future caller may want the flag without re-deriving
   * it.
   */
  backlog: boolean
  rows: GroupableRow[]
  chips: WorkspacePlatformChip[]
  /** Availability, including TikTok, carried with the initial server payload. */
  platformAccounts?: Partial<Record<string, boolean>>
  /** Physical mobile device slot bound to this Content's chosen Akun identity. */
  deviceSlot?: AccountDeviceSlotSummary | null
  /** Active TikTok account cart readiness for this Content's chosen handle. */
  tiktokCartStatus?: 'unreviewed' | 'not_ready' | 'ready' | null
  /**
   * The PRIMARY product's identity (position 1, ADR-0008). Carried because the
   * centre pane shows it under the photo — the same fields the preview morph's
   * overlay reads, resolved against the registry by the caller.
   */
  primaryProductName: string
  primaryBrand: string
  /**
   * EVERY featured product, in position order — the Edit tab replaces the whole
   * list at once (`PATCH productIds`, ADR-0008), so it needs all of them.
   */
  products: WorkspaceProductRef[]
  /**
   * The same shape the gallery card renders from.
   *
   * Carried so the panel row can use the gallery's OWN card component instead
   * of a lookalike: a Content must not appear as a different thing depending on
   * which surface shows it, and a second rendering is exactly how the two drift
   * (the row used to show a bare thumbnail with no overlay).
   */
  photo: ContentItemLike
}

/**
 * The gallery's own card type, reused rather than re-declared.
 *
 * A loosened copy would compile today and drift the moment `ContentItem` gains
 * a field — and the whole point of carrying this is that the panel renders the
 * SAME card component, so the types have to be the same type.
 */
export type ContentItemLike = ContentItem

export interface GroupableContentLike extends GroupableContent {
  /** The Content's jenis — carried so the centre pane can branch on a reel. */
  jenis?: string
  /** The handle this Content posts as on every platform (2026-09-26). */
  accountUsername?: string | null
  /** PRIMARY product identity (position 1). Empty when the Content has none. */
  primaryProductName?: string
  primaryBrand?: string
  /**
   * EVERY featured product in position order — what the Edit tab's table seeds
   * from. Sending only the primary left that table empty, so a Content with
   * products read as "none chosen" and the picker looked broken.
   */
  products?: WorkspaceProductRef[]
  /** How the asset was produced — shown as a badge on the card. */
  creationMethod?: ContentItem['creationMethod']
  creatorId?: string | null
  creatorName?: string | null
  /** Free-form labels (2026-10-07) — the Edit tab's tag picker seeds from these. */
  tags?: string[]
  tagIds?: string[]
  tagDetails?: ContentItem['tagDetails']
  /** When it was uploaded — drives the freshness badge and Date Register. */
  uploadedAt?: string
}

export function buildWorkspaceRows(
  contents: GroupableContentLike[],
  rows: GroupableRow[],
  /**
   * Per Content, which target platforms have an Akun — see
   * `platformAccountAvailability`. A Content missing from this map (it has no
   * TikTok publication yet, or no matching Akun anywhere) reports `no-account`,
   * which is the honest answer when the gate is the source publication and not
   * this platform's own registry.
   */
  platformAccounts: Record<string, Partial<Record<string, boolean>>> = {},
  deviceSlots: Record<string, AccountDeviceSlotSummary> = {},
  options?: {
    crossPostPrefs?: Record<string, IdentityCrossPostSetting>
    tiktokCartStatuses?: Record<string, 'unreviewed' | 'not_ready' | 'ready'>
  },
): WorkspaceRow[] {
  const rowsByContent = new Map<string, GroupableRow[]>()
  for (const row of rows) {
    const list = rowsByContent.get(row.contentId) ?? []
    list.push(row)
    rowsByContent.set(row.contentId, list)
  }

  return contents.map((item) => {
    const own = rowsByContent.get(item.id) ?? []
    const uploads = item.publishedUploads ?? []
    const accounts = platformAccounts[item.id] ?? {}
    const identityKey = item.accountUsername ? normalizeUsername(item.accountUsername) : ''
    const deviceSlot = identityKey ? deviceSlots[identityKey] ?? null : null
    const crossPostSetting = identityKey ? options?.crossPostPrefs?.[identityKey] ?? null : null
    const tiktokCartStatus = identityKey ? options?.tiktokCartStatuses?.[identityKey] ?? null : null
    return {
      contentId: item.id,
      contentCode: item.contentCode,
      picName: item.picName ?? null,
      accountUsername: item.accountUsername ?? null,
      platformAccounts: accounts,
      ...(deviceSlot ? { deviceSlot } : {}),
      ...(tiktokCartStatus ? { tiktokCartStatus } : {}),
      jenis: item.jenis ?? (item.videoFilename ? 'reel' : (item.slideFilenames?.length ?? 0) > 0 ? 'carousel' : 'single_photo'),
      primaryProductName: item.primaryProductName ?? '',
      primaryBrand: item.primaryBrand ?? '',
      products: item.products ?? [],
      photo: {
        id: item.id,
        filename: item.filename,
        jenis: item.jenis ?? (item.videoFilename ? 'reel' : (item.slideFilenames?.length ?? 0) > 0 ? 'carousel' : 'single_photo'),
        judul: null,
        contentCode: item.contentCode,
        creationMethod: item.creationMethod ?? null,
        creatorId: item.creatorId ?? null,
        creatorName: item.creatorName ?? null,
        // The Edit tab's tag picker seeds from here (2026-10-07). `?? []` for
        // legacy callers that build the shape without tags.
        tags: item.tags ?? [],
        tagIds: item.tagIds ?? [],
        tagDetails: item.tagDetails ?? [],
        videoFilename: item.videoFilename,
        // The gallery's card counts these for its slide pill, so they have to be
        // the REAL slides — an empty list silently dropped the pill.
        slideFilenames: item.slideFilenames ?? [],
        products: [],
        picName: item.picName ?? '',
        uploadedAt: item.uploadedAt ?? '',
      },
      // A reel stores its media in the video column and leaves the photo column
      // empty, so a preview that only read `filename` would render it blank.
      previewFilename: item.filename || item.videoFilename || '',
      // A reel is one piece of media, so its slides stay out: there is nothing
      // to flip through, and mixing a video with stills would misrepresent it.
      mediaFilenames: item.videoFilename
        ? [item.videoFilename]
        : [item.filename, ...(item.slideFilenames ?? [])].filter((f) => f !== ''),
      publishedUploads: uploads,
      // The same rule the backlog query reads, so the mark and the list cannot
      // disagree. A product is required: a Content without one cannot be
      // marketed either way, and marking it would be noise that never clears.
      backlog: needsTiktokBackfill({
        platforms: uploads.map((u) => u.platform),
        hasProduct: (item.primaryProductName ?? '') !== '',
      }),
      rows: own,
      chips: PLATFORM_CHIP_ORDER.map((platform) => ({
        platform,
        state: resolveChipState(
          own,
          uploads,
          platform,
          accounts[platform] === true,
          isPlatformAutoCrossPosted(platform, crossPostSetting),
        ),
        row: own.find((r) => r.platform === platform) ?? null,
        upload: uploads.find((u) => u.platform === platform) ?? null,
      })),
    }
  })
}

/**
 * The state of one platform, from the three things that can describe it.
 *
 * The order matters and is the whole rule: a **live queue row wins**, because a
 * Content can be reposted — an Unggahan may exist from an earlier round while a
 * fresh row is still being worked. Reading the Unggahan first would report
 * "done" over work that is actively in flight.
 *
 * With no row, an Unggahan means the work IS done. Failing that, the chip has
 * to say WHY there is nothing to do, and that is what `hasAccount` answers:
 * without it, "waiting to be posted" and "nobody registered an account here"
 * are the same shape on the payload and the chip could only guess. The
 * distinction matters because the fixes are opposite — one needs the operator
 * to post, the other to register an Akun.
 *
 * A Content with no TikTok publication yet reports `waiting` on every target,
 * because the gate it is actually behind is the source, not its own account.
 */
function resolveChipState(
  rows: GroupableRow[],
  uploads: PublishedUpload[],
  platform: string,
  hasAccount: boolean,
  crossPostedFromInstagram = false,
): ChipState {
  const row = rows.find((r) => r.platform === platform)
  if (row) {
    if (row.status === 'pending' && crossPostedFromInstagram) return 'auto-ig'
    return row.status
  }
  if (uploads.some((u) => u.platform === platform)) return 'completed'
  if (crossPostedFromInstagram) return 'auto-ig'
  return hasAccount ? 'waiting' : 'no-account'
}

/**
 * Re-project left-rail platform chip states against live Instagram cross-post prefs
 * without mutating active/published/failed states.
 */
export function applyCrossPostPrefsToRows(
  rows: WorkspaceRow[],
  crossPostPrefs: Record<string, IdentityCrossPostSetting>,
): WorkspaceRow[] {
  return rows.map((row) => {
    const identityKey = row.accountUsername ? normalizeUsername(row.accountUsername) : ''
    const setting = identityKey ? crossPostPrefs[identityKey] ?? null : null
    let changed = false
    const nextChips = row.chips.map((chip) => {
      const crossPosted = isPlatformAutoCrossPosted(chip.platform, setting)
      let nextState = chip.state
      if (
        crossPosted &&
        (chip.state === 'waiting' || chip.state === 'pending' || chip.state === 'no-account')
      ) {
        nextState = 'auto-ig'
      } else if (!crossPosted && chip.state === 'auto-ig') {
        nextState = resolveChipState(
          row.rows,
          row.publishedUploads,
          chip.platform,
          row.platformAccounts?.[chip.platform] === true,
          false,
        )
      }
      if (nextState !== chip.state) {
        changed = true
        return { ...chip, state: nextState }
      }
      return chip
    })
    return changed ? { ...row, chips: nextChips } : row
  })
}

/**
 * The chip state for one platform of an already-built row.
 *
 * Reads from `chips` rather than re-deriving, so the panel cannot answer
 * differently from the list it was built from. An unknown platform — one absent
 * from `PLATFORM_CHIP_ORDER` — has no chip and is reported as `no-account`,
 * matching how the grouping sort treats unknown platforms (never first).
 */
export function platformChipState(row: WorkspaceRow, platform: string): ChipState {
  return row.chips.find((c) => c.platform === platform)?.state ?? 'no-account'
}
