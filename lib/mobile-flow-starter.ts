import 'server-only'
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { mobileFlows } from '@/db/schema'
import { isUploadKind, type MobileFlowAction, type MobileFlowStep } from '@/connector/protocol/mobile-flow'
import { DEVICE_ALBUM_NAME } from '@/connector/protocol/mobile-upload-media'
import type { MobileMcpPlatform } from './device-slot-types'
import type { FlowScope } from './mobile-flows'

const MAX_TARGETS = 6

/** What an agent starts from on a phone nobody calibrated yet. Unproven until a test passes. */
const SUGGESTED_READ_STEPS: readonly MobileFlowStep[] = [
  { id: 'buka-postingan', title: 'Buka postingan', action: { do: 'open_post' } },
  { id: 'tutup-popup', title: 'Tutup popup bila ada', optional: true, action: { do: 'close_popup' } },
  {
    id: 'baca-tayangan',
    title: 'Baca jumlah tayangan',
    action: { do: 'read', metric: 'views', target: ['tayangan', 'penayangan', 'views'] },
  },
  {
    id: 'baca-suka',
    title: 'Baca jumlah suka',
    optional: true,
    action: { do: 'read', metric: 'likes', target: ['suka', 'likes'] },
  },
  {
    id: 'baca-komentar',
    title: 'Baca jumlah komentar',
    optional: true,
    action: { do: 'read', metric: 'comments', target: ['komentar', 'comments'] },
  },
]

/** The length shown on a video in a gallery, e.g. `0:17`. Photos have none. */
const DURATION = 're:\\b\\d{1,2}:\\d{2}\\b'

const CLOSE_KEYBOARD: MobileFlowStep = { id: 'tutup-keyboard', title: 'Tutup keyboard', action: { do: 'back' } }

/**
 * The connector copies the media of one job into an album of its own. Opening it first keeps the
 * private pictures and videos of the phone's owner out of reach (ADR-0109).
 */
const OUR_ALBUM: MobileFlowStep = {
  id: 'album-livou',
  title: 'Pilih album Livou',
  action: { do: 'tap', target: [`exact:${DEVICE_ALBUM_NAME}`] },
}

const OPEN_TIKTOK_ALBUMS: MobileFlowStep = {
  id: 'buka-album',
  title: 'Buka daftar album',
  action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/tv_title', 'exact:Terbaru', 'exact:Recents', 'exact:Recent'] },
}

const OPEN_INSTAGRAM_ALBUMS: MobileFlowStep = {
  id: 'buka-album',
  title: 'Buka daftar album',
  action: { do: 'tap', target: ['com.instagram.android:id/gallery_folder_menu_tv', 'exact:Terbaru', 'exact:Recents'] },
}

/** Instagram writes the caption on a page of its own; its tick leads back to the share button. */
const CLOSE_INSTAGRAM_CAPTION: MobileFlowStep = {
  id: 'selesai-caption',
  title: 'Tutup halaman caption bila terbuka',
  optional: true,
  action: { do: 'tap', target: ['exact:Selesai', 'exact:Done', 'exact:OK'] },
}

const SUGGESTED_UPLOAD_STEPS: Record<MobileMcpPlatform, readonly MobileFlowStep[]> = {
  shopee: [
    {
      id: 'buka-live-video',
      title: 'Buka Live & Video',
      optional: true,
      action: { do: 'tap', target: ['tab_bar_button_video_and_live', 'exact:Live & Video'] },
    },
    {
      id: 'buat-video',
      title: 'Tekan tombol buat video',
      action: { do: 'tap', target: ['click top right create icon', 'exact:Buat Video'] },
    },
    {
      id: 'buka-galeri',
      title: 'Buka galeri',
      action: {
        do: 'tap',
        target: ['com.shopee.id:id/ll_gallery_entrance', 'com.shopee.id:id/tv_gallery_entrance'],
      },
    },
    {
      id: 'buka-album',
      title: 'Buka daftar album',
      action: { do: 'tap', target: ['com.shopee.id:id/lyt_pick_title', 'com.shopee.id:id/tv_pick_title'] },
    },
    OUR_ALBUM,
    { id: 'tab-video', title: 'Pilih tab Video', optional: true, action: { do: 'tap', target: ['exact:Video'] } },
    { id: 'pilih-video', title: 'Pilih video', action: { do: 'pick_media' } },
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri',
      action: { do: 'tap', target: ['com.shopee.id:id/tv_pick_top_next', 'com.shopee.id:id/tv_pick_next', 'exact:Lanjutkan', 'exact:Berikutnya'] },
    },
    {
      id: 'tutup-tips',
      title: 'Tutup tips bila ada',
      optional: true,
      action: { do: 'close_popup', target: ['com.shopee.id:id/btn_next'] },
    },
    {
      id: 'lanjut-edit',
      title: 'Lanjut dari edit video',
      action: { do: 'tap', target: ['com.shopee.id:id/tv_compress', 'exact:Lanjutkan', 'exact:Berikutnya'] },
    },
    {
      id: 'tambah-produk',
      title: 'Buka daftar produk',
      each: 'product',
      action: {
        do: 'tap',
        target: [
          'com.shopee.id.dfpluginshopee16:id/tv_add_more',
          'com.shopee.id.dfpluginshopee16:id/add_product_panel_view',
          'Tambah Produk',
        ],
      },
    },
    {
      id: 'cari-produk',
      title: 'Cari nama produk',
      each: 'product',
      action: { do: 'type_product', target: ['edittext'] },
    },
    // Shopee starts with the favourites of the account, which a new account does not have.
    {
      id: 'semua-produk',
      title: 'Cari di semua produk',
      each: 'product',
      optional: true,
      action: { do: 'tap', target: ['exact:Semua', 'exact:All'] },
    },
    {
      id: 'pilih-produk',
      title: 'Tambah produk yang cocok',
      each: 'product',
      action: { do: 'tap_product', target: ['exact:Tambah'] },
    },
    // Shopee may lay an error page over the product it did add; one step back shows "Selesai".
    {
      id: 'tutup-error',
      title: 'Tutup halaman error Shopee bila muncul',
      each: 'product',
      optional: true,
      action: { do: 'tap', target: ['com.shopee.id:id/home_btn'] },
    },
    {
      id: 'simpan-produk',
      title: 'Simpan produk',
      each: 'product',
      action: { do: 'tap', target: ['exact:Selesai', 'exact:Simpan', 'exact:Konfirmasi'] },
    },
    {
      id: 'isi-caption',
      title: 'Isi caption',
      action: { do: 'type_caption', target: ['com.shopee.id.dfpluginshopee16:id/et_caption', 'edittext'] },
    },
    {
      id: 'tutup-keyboard',
      title: 'Tutup keyboard',
      action: { do: 'tap', target: ['com.shopee.id.dfpluginshopee16:id/tv_right', 'exact:OK'] },
    },
    {
      id: 'siap-posting',
      title: 'Siap di tombol Posting',
      action: { do: 'publish', target: ['com.shopee.id.dfpluginshopee16:id/btn_post', 'exact:Posting'] },
    },
  ],
  tiktok: [
    {
      id: 'buat-video',
      title: 'Tekan tombol buat (+)',
      action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/osa', 'exact:Buat', 'exact:Create'] },
    },
    {
      id: 'buka-galeri',
      title: 'Buka galeri',
      optional: true,
      // Newer versions show a bare thumbnail here, without any label.
      action: {
        do: 'tap',
        target: ['com.ss.android.ugc.trill:id/upload_hot_area', 'exact:Unggah', 'exact:Upload', 'exact:Album'],
      },
    },
    OPEN_TIKTOK_ALBUMS,
    OUR_ALBUM,
    { id: 'tab-video', title: 'Pilih tab Video', action: { do: 'tap', target: ['exact:Videos', 'exact:Video'] } },
    // The "All" tab sometimes lists photos only. A duration label is something no photo has.
    {
      id: 'pilih-video',
      title: 'Pilih video',
      action: { do: 'pick_media', target: ['com.ss.android.ugc.trill:id/gzq', DURATION] },
    },
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri',
      action: {
        do: 'tap',
        target: ['com.ss.android.ugc.trill:id/q5a', 'com.ss.android.ugc.trill:id/q5b', 'exact:Berikutnya', 'exact:Next'],
      },
    },
    {
      id: 'tunggu-edit',
      title: 'Tunggu halaman edit terbuka',
      // "Your Story" only exists here; "Next" is on the page before as well.
      action: {
        do: 'wait_for',
        target: [
          'com.ss.android.ugc.trill:id/q5k',
          'com.ss.android.ugc.trill:id/tv_quick_publish',
          'exact:Your Story',
          'exact:Story Anda',
          'exact:Cerita Anda',
        ],
        timeoutMs: 20_000,
      },
    },
    // TikTok may lay a stranger's song over the sound of the video.
    {
      id: 'hapus-musik',
      title: 'Hapus musik otomatis dari TikTok',
      optional: true,
      action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/e9_'] },
    },
    {
      id: 'lanjut-edit',
      title: 'Lanjut dari edit video',
      action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/q5k', 'exact:Berikutnya', 'exact:Next'] },
    },
    {
      id: 'isi-caption',
      title: 'Isi caption',
      action: { do: 'type_caption', target: ['com.ss.android.ugc.trill:id/hhq', 'edittext'] },
    },
    CLOSE_KEYBOARD,
    {
      id: 'siap-posting',
      title: 'Siap di tombol Posting',
      action: { do: 'publish', target: ['com.ss.android.ugc.trill:id/tr0', 'exact:Posting', 'exact:Post'] },
    },
  ],
  instagram: [
    {
      id: 'buat-reel',
      title: 'Tekan tombol buat (+)',
      action: {
        do: 'tap',
        target: ['com.instagram.android:id/action_bar_left_button', 'com.instagram.android:id/creation_tab'],
      },
    },
    // Instagram asks this after every upload that stopped halfway, a test included.
    {
      id: 'mulai-baru',
      title: 'Mulai video baru bila ditawari draf lama',
      optional: true,
      action: { do: 'tap', target: ['exact:Start new video', 'exact:Mulai video baru'] },
    },
    {
      id: 'mode-reel',
      title: 'Pilih Reel bila ada',
      optional: true,
      action: { do: 'tap', target: ['com.instagram.android:id/cam_dest_clips', 'exact:REEL', 'exact:Reel'] },
    },
    OPEN_INSTAGRAM_ALBUMS,
    OUR_ALBUM,
    {
      id: 'pilih-video',
      title: 'Pilih video',
      action: { do: 'pick_media', target: ['com.instagram.android:id/gallery_grid_item_label', DURATION] },
    },
    // Some accounts have no Reel choice. A video picked as a post becomes a reel after this button.
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri bila diminta',
      optional: true,
      action: { do: 'tap', target: ['com.instagram.android:id/next_button_textview'] },
    },
    {
      id: 'tunggu-edit',
      title: 'Tunggu halaman edit terbuka',
      action: { do: 'wait_for', target: ['com.instagram.android:id/clips_right_action_button'], timeoutMs: 20_000 },
    },
    {
      id: 'lanjut-edit',
      title: 'Lanjut dari edit video',
      action: {
        do: 'tap',
        target: ['com.instagram.android:id/clips_right_action_button', 'exact:Selanjutnya', 'exact:Berikutnya', 'exact:Next'],
      },
    },
    {
      id: 'tutup-tips',
      title: 'Tutup tips bila ada',
      optional: true,
      action: { do: 'close_popup', target: ['com.instagram.android:id/bb_primary_action_container'] },
    },
    {
      id: 'isi-caption',
      title: 'Isi caption',
      action: { do: 'type_caption', target: ['com.instagram.android:id/caption_input_text_view', 'edittext'] },
    },
    CLOSE_KEYBOARD,
    CLOSE_INSTAGRAM_CAPTION,
    {
      id: 'siap-posting',
      title: 'Siap di tombol Bagikan',
      action: { do: 'publish', target: ['com.instagram.android:id/share_button', 'exact:Bagikan', 'exact:Share'] },
    },
  ],
  facebook: [
    {
      id: 'buat-postingan',
      title: 'Buka kotak postingan',
      action: { do: 'tap', target: ['Apa yang Anda pikirkan', "What's on your mind"] },
    },
    {
      id: 'buka-galeri',
      title: 'Buka galeri',
      optional: true,
      action: { do: 'tap', target: ['Foto/video', 'Photo/video'] },
    },
    { id: 'pilih-video', title: 'Pilih video', action: { do: 'pick_media' } },
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri',
      optional: true,
      action: { do: 'tap', target: ['exact:Selesai', 'exact:Berikutnya', 'exact:Next'] },
    },
    {
      id: 'isi-caption',
      title: 'Isi caption',
      action: { do: 'type_caption', target: ['Apa yang Anda pikirkan', "What's on your mind"] },
    },
    CLOSE_KEYBOARD,
    {
      id: 'siap-posting',
      title: 'Siap di tombol Posting',
      action: { do: 'publish', target: ['exact:Posting', 'exact:Post'] },
    },
  ],
}

/** Screens that photos and videos share. */
function pickSteps(platform: MobileMcpPlatform, ids: readonly string[]): MobileFlowStep[] {
  return SUGGESTED_UPLOAD_STEPS[platform].filter((step) => ids.includes(step.id))
}

/** Photos take another way through the same apps (ADR-0109). Proven on a Galaxy S22. */
const SUGGESTED_PHOTO_STEPS: Partial<Record<MobileMcpPlatform, readonly MobileFlowStep[]>> = {
  tiktok: [
    ...pickSteps('tiktok', ['buat-video', 'buka-galeri']),
    OPEN_TIKTOK_ALBUMS,
    OUR_ALBUM,
    // On from the start on the phone we know, where pressing it would switch it off.
    {
      id: 'pilih-banyak',
      title: 'Nyalakan pilih beberapa',
      optional: true,
      action: {
        do: 'tap',
        target: ['com.ss.android.ugc.trill:id/r0h', 'exact:Pilih', 'exact:Pilih beberapa', 'exact:Select multiple'],
        unlessSelected: true,
      },
    },
    {
      id: 'pilih-foto',
      title: 'Pilih foto berurutan',
      action: { do: 'pick_photos', target: ['com.ss.android.ugc.trill:id/mk4'] },
    },
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri',
      // The button counts along, as in "Berikutnya (5)".
      action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/ztv', 're:^\\s*(berikutnya|next) \\(\\d+\\)', 'exact:Berikutnya', 'exact:Next'] },
    },
    ...pickSteps('tiktok', ['tunggu-edit', 'lanjut-edit']),
    // Photo posts have a title above the description, and neither field says which one it is. Better
    // to stop on another app version than to put the whole caption in the short title.
    {
      id: 'isi-caption',
      title: 'Isi deskripsi',
      action: { do: 'type_caption', target: ['com.ss.android.ugc.trill:id/ixs', 're:buat deskripsi'] },
    },
    ...pickSteps('tiktok', ['tutup-keyboard', 'siap-posting']),
  ],
  instagram: [
    ...pickSteps('instagram', ['buat-reel']).map((step) => ({ ...step, id: 'buat-postingan' })),
    {
      id: 'mode-postingan',
      title: 'Pilih Postingan bila ada',
      optional: true,
      action: { do: 'tap', target: ['com.instagram.android:id/cam_dest_feed'], unlessSelected: true },
    },
    OPEN_INSTAGRAM_ALBUMS,
    OUR_ALBUM,
    // Instagram cuts a 4:5 photo square, and hides this button once several can be picked.
    {
      id: 'potongan-asli',
      title: 'Pakai ukuran asli foto, tidak dipotong persegi',
      optional: true,
      action: { do: 'tap', target: ['com.instagram.android:id/croptype_toggle_button', 'exact:Ubah potongan'] },
    },
    {
      id: 'pilih-banyak',
      title: 'Nyalakan pilih beberapa',
      action: {
        do: 'tap',
        target: ['com.instagram.android:id/multi_select_slide_button_alt', 'exact:Pilih', 'exact:Select'],
        unlessSelected: true,
      },
    },
    {
      id: 'pilih-foto',
      title: 'Pilih foto berurutan',
      action: { do: 'pick_photos', target: ['com.instagram.android:id/gallery_grid_item_thumbnail'], firstPicked: true },
    },
    {
      id: 'lanjut-galeri',
      title: 'Lanjut dari galeri',
      action: { do: 'tap', target: ['com.instagram.android:id/next_button_textview', 'exact:Selanjutnya', 'exact:Berikutnya', 'exact:Next'] },
    },
    {
      id: 'lanjut-edit',
      title: 'Lanjut dari edit foto',
      action: { do: 'tap', target: ['com.instagram.android:id/next_button_textview', 'exact:Selanjutnya', 'exact:Berikutnya', 'exact:Next'] },
    },
    ...pickSteps('instagram', ['tutup-tips', 'isi-caption', 'tutup-keyboard']),
    CLOSE_INSTAGRAM_CAPTION,
    ...pickSteps('instagram', ['siap-posting']),
  ],
}

/** Resource IDs come first because they ignore the app language; labels survive an app update. */
export function suggestedSteps(scope: Pick<FlowScope, 'platform' | 'kind'>): readonly MobileFlowStep[] {
  if (scope.kind === 'upload_photos') return SUGGESTED_PHOTO_STEPS[scope.platform] ?? []
  return scope.kind === 'upload_post' ? SUGGESTED_UPLOAD_STEPS[scope.platform] : SUGGESTED_READ_STEPS
}

const targetsOf = (action: MobileFlowAction): readonly string[] => ('target' in action && action.target) || []

/**
 * Keeps the steps of `base` and lets every step also recognise what the same step looked like
 * elsewhere. Own targets stay in front: an ID from another app version may name another button here.
 */
export function withKnownTargets(
  base: readonly MobileFlowStep[],
  others: readonly (readonly MobileFlowStep[])[],
): MobileFlowStep[] {
  return base.map((step) => {
    const same = others.flatMap((steps) => steps.filter((item) => item.id === step.id && item.action.do === step.action.do))
    const own = targetsOf(step.action)
    // Without targets of its own a step means "any", which more targets would only narrow down.
    if (same.length === 0 || own.length === 0) return step
    const target = [...new Set([...own, ...same.flatMap((item) => targetsOf(item.action))])].slice(0, MAX_TARGETS)
    return { ...step, action: { ...step.action, target } as MobileFlowAction }
  })
}

/**
 * Adds optional steps that only some phones need, each after the step it follows elsewhere. Steps
 * that are required here may not be required there, so the same goes for those a list made optional.
 */
export function withOptionalSteps(
  base: readonly MobileFlowStep[],
  known: readonly MobileFlowStep[],
): MobileFlowStep[] {
  const optionalIds = new Set(known.filter((step) => step.optional).map((step) => step.id))
  const result = base.map((step) => (optionalIds.has(step.id) ? { ...step, optional: true } : step))
  known.forEach((step, index) => {
    if (!step.optional || result.some((item) => item.id === step.id)) return
    const before = known.slice(0, index).findLast((item) => result.some((other) => other.id === item.id))
    if (before) result.splice(result.findIndex((item) => item.id === before.id) + 1, 0, step)
  })
  return result
}

/**
 * The best steps for a phone that has none: those of the phone where they were proven last, enriched
 * with what every other proven phone and the built-in list know. One repair helps all later phones.
 */
export async function bestKnownSteps(
  db: DbConnection,
  scope: FlowScope,
): Promise<{ basedOn: 'other_phone' | 'suggestion'; steps: readonly MobileFlowStep[] }> {
  const suggestion = suggestedSteps(scope)
  const proven = await db
    .select({ steps: mobileFlows.steps })
    .from(mobileFlows)
    .where(
      and(
        eq(mobileFlows.workspaceId, scope.workspaceId),
        ne(mobileFlows.deviceId, scope.deviceId),
        eq(mobileFlows.platform, scope.platform),
        eq(mobileFlows.kind, scope.kind),
        isNotNull(mobileFlows.testedAt),
        isNull(mobileFlows.brokenAt),
      ),
    )
    .orderBy(desc(sql`greatest(${mobileFlows.testedAt}, coalesce(${mobileFlows.lastSuccessAt}, ''))`))
    .limit(10)
  const [best, ...others] = proven.map((flow) => flow.steps)
  const steps = best && withKnownTargets(best, [suggestion, ...others])
  return steps
    ? { basedOn: 'other_phone', steps: isUploadKind(scope.kind) ? withOptionalSteps(steps, suggestion) : steps }
    : { basedOn: 'suggestion', steps: suggestion }
}
