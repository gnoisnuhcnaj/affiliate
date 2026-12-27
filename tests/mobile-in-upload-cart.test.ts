import type { execFile } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import {
  captureAdbFailureScreenshot,
  createDefaultMobileMcpUploadDriver,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMultiDeviceUploadScheduler,
  type MobileUploadJobsClient,
} from '@/connector/core/mobile-upload-scheduler'
import type { ClaimedMobileUploadJob } from '@/connector/protocol/mobile-upload-jobs'
import type { MobileCalibrationConfig } from '@/connector/protocol/mobile-calibration'
import type { StagedJobMedia } from '@/connector/core/mobile-media-transfer'
import { withOwnProfile } from './helpers/fake-phone'

function makeJob(
  platform: ClaimedMobileUploadJob['platform'],
  overrides: Partial<ClaimedMobileUploadJob> = {},
): ClaimedMobileUploadJob {
  return {
    stageId: `stage-${platform}`,
    queueId: `queue-${platform}`,
    contentId: 'clrJYDp4zdInSdHaZRSxe',
    contentCode: '001-R',
    workspaceId: 'ws-1',
    deviceId: 'dev-a30',
    deviceName: 'Galaxy A30',
    deviceSerial: 'R58M364DQSA',
    slotNumber: 1,
    accountId: `acc-${platform}`,
    expectedUsername: 'sliceoflivou',
    platform,
    caption: 'This is how to style the Odette Oversized Shirt in Black',
    productNames: ['Odette Oversized Shirt'],
    scheduledAt: '2026-12-13T07:00:00.000Z',
    claimToken: 'x'.repeat(43),
    fence: 1,
    leaseExpiresAt: '2026-12-13T07:03:00.000Z',
    ...overrides,
  }
}

function makeStaged(): StagedJobMedia {
  return {
    jobId: 'job-1',
    queueId: 'queue-1',
    deviceSerial: 'R58M364DQSA',
    localDir: '/tmp/job-1',
    remoteDir: '/sdcard/DCIM/LivouUpload/job-1',
    items: [
      {
        index: 0,
        objectKey: 'contents/001-R/001-R_01.mp4',
        kind: 'video',
        fileName: 'livouupload_01.mp4',
        localPath: '/tmp/job-1/livouupload_01.mp4',
        remotePath: '/sdcard/DCIM/LivouUpload/job-1/livouupload_01.mp4',
        bytes: 14_738_856,
        sha256: 'b'.repeat(64),
      },
    ],
    cleanup: async () => {},
  }
}

describe('Galaxy A30 in-upload product cart selection & multi-platform composer flows', () => {
  it('runs Shopee Video 2-step create, selects gallery video + Tambah Produk (Semua tab -> Selesai), types caption, and posts', async () => {
    let stage = 'home'
    const typed: string[] = []
    const tappedLabels: string[] = []

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.shopee.id:id/labelUserName', coordinates: { x: 200, y: 120, width: 200, height: 40 } },
        { type: 'ImageView', text: '', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_video: [
        { type: 'ImageView', text: '', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
        { type: 'ViewGroup', text: '', label: 'click top right create icon', identifier: '', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', text: 'Galeri', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery_all: [
        { type: 'TextView', text: 'Semua', coordinates: { x: 0, y: 233, width: 360, height: 116 } },
        { type: 'TextView', text: 'Video', label: 'Video', coordinates: { x: 360, y: 233, width: 360, height: 116 } },
      ],
      gallery_video: [
        { type: 'ImageView', text: '', identifier: 'com.shopee.id:id/iv_picture', coordinates: { x: 270, y: 623, width: 268, height: 268 } },
        { type: 'LinearLayout', text: '', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 443, y: 623, width: 95, height: 95 } },
      ],
      gallery_selected: [
        { type: 'TextView', text: 'Lanjutkan', identifier: 'com.shopee.id:id/tv_pick_next', enabled: false, coordinates: { x: 821, y: 2098, width: 227, height: 74 } },
        { type: 'TextView', text: 'Lanjutkan (1)', identifier: 'com.shopee.id:id/tv_pick_top_next', enabled: true, coordinates: { x: 765, y: 1886, width: 283, height: 74 } },
      ],
      education_popup: [
        { type: 'FrameLayout', text: 'Kualitas Upload', identifier: 'com.shopee.id:id/fl_education_tips', coordinates: { x: 42, y: 800, width: 996, height: 600 } },
        { type: 'TextView', text: 'OK', identifier: 'com.shopee.id:id/btn_next', coordinates: { x: 42, y: 2009, width: 996, height: 116 } },
        { type: 'TextView', text: 'Lanjutkan', identifier: 'com.shopee.id:id/tv_compress', coordinates: { x: 803, y: 2072, width: 224, height: 74 } },
      ],
      editor: [
        { type: 'TextView', text: 'Lanjutkan', identifier: 'com.shopee.id:id/tv_compress', coordinates: { x: 803, y: 2072, width: 224, height: 74 } },
      ],
      posting_initial: [
        { type: 'EditText', text: '', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Tambah Produk', identifier: 'com.shopee.id.dfpluginshopee16:id/tv_add_product_title', coordinates: { x: 32, y: 675, width: 282, height: 54 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      product_picker: [
        { type: 'EditText', text: '', identifier: '', coordinates: { x: 126, y: 240, width: 886, height: 56 } },
        { type: 'TextView', text: 'Favorit Saya', coordinates: { x: 0, y: 347, width: 540, height: 115 } },
        { type: 'TextView', text: 'Semua', coordinates: { x: 540, y: 347, width: 540, height: 115 } },
      ],
      product_favorit_empty: [
        { type: 'EditText', text: 'Odette Oversized Shirt', coordinates: { x: 126, y: 240, width: 886, height: 56 } },
        { type: 'TextView', text: 'Semua', coordinates: { x: 540, y: 347, width: 540, height: 115 } },
        { type: 'TextView', text: 'Hasil Tidak Ditemukan', coordinates: { x: 300, y: 900, width: 480, height: 50 } },
      ],
      product_semua_results: [
        { type: 'EditText', text: 'Odette Oversized Shirt', coordinates: { x: 126, y: 240, width: 886, height: 56 } },
        { type: 'TextView', text: 'Semua', coordinates: { x: 540, y: 347, width: 540, height: 115 } },
        { type: 'TextView', text: 'LIVOU - Odette Oversized Shirt', coordinates: { x: 295, y: 715, width: 755, height: 42 } },
        { type: 'TextView', text: 'Tambah', coordinates: { x: 857, y: 894, width: 135, height: 42 } },
      ],
      product_confirm_sheet: [
        { type: 'TextView', text: 'Ubah Informasi Produk', coordinates: { x: 100, y: 1500, width: 600, height: 50 } },
        { type: 'TextView', text: 'Selesai', coordinates: { x: 472, y: 2109, width: 137, height: 53 } },
      ],
      posting_with_product: [
        { type: 'TextView', text: 'LIVOU - Odette Oversized Shirt', identifier: 'com.shopee.id.dfpluginshopee16:id/tv_product_title', coordinates: { x: 135, y: 787, width: 817, height: 54 } },
        { type: 'EditText', text: '', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      posting_with_caption: [
        { type: 'EditText', text: 'This is how to style the Odette Oversized Shirt in Black', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Berhasil diterbitkan https://shopee.co.id/universal-link/video/abc', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        const x = Number(args.x ?? 0)
        tappedLabels.push(`${stage}@(${x},${y})`)
        if (stage === 'home') stage = 'live_video'
        else if (stage === 'live_video') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery_all'
        else if (stage === 'gallery_all') stage = 'gallery_video'
        else if (stage === 'gallery_video') stage = 'gallery_selected'
        else if (stage === 'gallery_selected') {
          expect(y).toBe(1923)
          stage = 'education_popup'
        } else if (stage === 'education_popup') {
          expect(y).toBe(2067)
          stage = 'editor'
        } else if (stage === 'editor') stage = 'posting_initial'
        else if (stage === 'posting_initial' && y > 600 && y < 800) stage = 'product_picker'
        else if (stage === 'product_favorit_empty' && x > 500 && y < 550) stage = 'product_semua_results'
        else if (stage === 'product_semua_results' && y > 850) stage = 'product_confirm_sheet'
        else if (stage === 'product_confirm_sheet' && y > 2000) stage = 'posting_with_product'
        else if (stage === 'posting_with_caption' && y > 2000) stage = 'published'
      }
      if (toolName === 'mobile_type_keys') {
        const text = String(args.text ?? '')
        typed.push(text)
        if (stage === 'product_picker') stage = 'product_favorit_empty'
        else if (stage === 'posting_with_product') stage = 'posting_with_caption'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('shopee'), makeStaged())
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://shopee.co.id/universal-link/video/abc',
      }),
    )
    expect(typed).toEqual([
      'Odette Oversized Shirt',
      'This is how to style the Odette Oversized Shirt in Black',
    ])
    expect(tappedLabels.some((item) => item.startsWith('product_favorit_empty'))).toBe(true)
    expect(tappedLabels.some((item) => item.startsWith('product_confirm_sheet'))).toBe(true)
  })

  it('runs TikTok Videos tab (skipping Camera tile) + Link -> Product showcase search + invisible modal + Edit Anchor + Post', async () => {
    let stage = 'home'
    const typed: string[] = []
    let usedRatioTap = false

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: '@sliceoflivou', identifier: 'com.ss.android.ugc.trill:id/taw', coordinates: { x: 540, y: 420, width: 240, height: 50 } },
        { type: 'Button', text: '', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker_all: [
        { type: 'FrameLayout', text: '', label: 'Videos', coordinates: { x: 246, y: 209, width: 247, height: 118 } },
      ],
      picker_videos: [
        { type: 'FrameLayout', text: '', label: 'Camera', identifier: 'com.ss.android.ugc.trill:id/cam', coordinates: { x: 5, y: 332, width: 353, height: 353 } },
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      preview: [
        { type: 'Button', text: 'Next', identifier: 'com.ss.android.ugc.trill:id/q5b', coordinates: { x: 550, y: 2056, width: 488, height: 116 } },
      ],
      editor: [
        { type: 'LinearLayout', text: 'Next', identifier: 'com.ss.android.ugc.trill:id/q5i', coordinates: { x: 205, y: 2091, width: 843, height: 116 } },
      ],
      post_initial: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Link', label: 'Link', identifier: 'com.ss.android.ugc.trill:id/e20', coordinates: { x: 0, y: 1203, width: 1080, height: 132 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      link_sheet: [
        { type: 'TextView', text: 'Product', identifier: 'com.ss.android.ugc.trill:id/tv_anchor', coordinates: { x: 173, y: 1855, width: 765, height: 50 } },
        { type: 'TextView', text: 'LIVE Events', identifier: 'com.ss.android.ugc.trill:id/tv_anchor', coordinates: { x: 173, y: 2010, width: 765, height: 50 } },
      ],
      showcase_initial: [
        { type: 'EditText', text: '', coordinates: { x: 126, y: 264, width: 912, height: 47 } },
      ],
      showcase_search_focus: [
        { type: 'EditText', text: '', coordinates: { x: 205, y: 128, width: 833, height: 47 } },
      ],
      showcase_results: [
        { type: 'EditText', text: 'Odette Oversized Shirt', coordinates: { x: 205, y: 128, width: 833, height: 47 } },
        { type: 'ViewGroup', text: '', label: 'button_add_product', coordinates: { x: 744, y: 553, width: 294, height: 84 } },
      ],
      invisible_modal: [
        { type: 'FrameLayout', text: '', identifier: 'android:id/content', coordinates: { x: 0, y: 0, width: 1080, height: 2340 } },
      ],
      edit_anchor: [
        { type: 'EditText', text: 'LIVOU - Odette Oversized Shirt', label: 'edit_anchor_name_input', coordinates: { x: 42, y: 906, width: 972, height: 47 } },
        { type: 'ViewGroup', text: '', label: ' edit_anchor_add_button', coordinates: { x: 42, y: 2046, width: 996, height: 126 } },
      ],
      post_with_product: [
        { type: 'TextView', text: 'LIVOU - Odette Oversized Shirt', coordinates: { x: 115, y: 1246, width: 817, height: 50 } },
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      post_with_caption: [
        { type: 'EditText', text: 'This is how to style the Odette Oversized Shirt in Black', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000001', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const calibration: MobileCalibrationConfig = {
      version: 5,
      updatedAt: '2026-12-13T00:00:00.000Z',
      platforms: {
        tiktok: {
          updatedAt: '2026-12-13T00:00:00.000Z',
          roles: { gallery: ['exact:Videos', 'exact:Video'] },
        },
      },
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_get_screen_size') {
        return { content: [{ type: 'text', text: '1080x2340' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        if (stage === 'home') stage = 'picker_all'
        else if (stage === 'picker_all') stage = 'picker_videos'
        else if (stage === 'picker_videos') {
          expect(x).toBeGreaterThan(360)
          stage = 'preview'
        } else if (stage === 'preview') stage = 'editor'
        else if (stage === 'editor') stage = 'post_initial'
        else if (stage === 'post_initial') stage = 'link_sheet'
        else if (stage === 'link_sheet') stage = 'showcase_initial'
        else if (stage === 'showcase_initial') stage = 'showcase_search_focus'
        else if (stage === 'showcase_results') stage = 'invisible_modal'
        else if (stage === 'invisible_modal') {
          expect(x).toBe(540)
          expect(y).toBe(1261)
          usedRatioTap = true
          stage = 'edit_anchor'
        } else if (stage === 'edit_anchor') stage = 'post_with_product'
        else if (stage === 'post_with_caption') stage = 'published'
      }
      if (toolName === 'mobile_type_keys') {
        typed.push(String(args.text ?? ''))
        if (stage === 'showcase_search_focus') stage = 'showcase_results'
        else if (stage === 'post_with_product') stage = 'post_with_caption'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, {
      stepDelayMs: 0,
      stepJitterMs: 0,
      getCalibration: () => calibration,
    })
    const res = await driver(makeJob('tiktok'), makeStaged())
    expect(usedRatioTap).toBe(true)
    expect(typed).toEqual([
      'Odette Oversized Shirt',
      'This is how to style the Odette Oversized Shirt in Black',
    ])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000001',
        cartAttached: true,
      }),
    )
  })

  it('switches Instagram composer to REEL, skips Open camera tile, dismisses Edits/reuse overlays, shares via share_button, and sends self-comment', async () => {
    let stage = 'home'
    const typed: string[] = []

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.instagram.android:id/action_bar_title', coordinates: { x: 80, y: 90, width: 200, height: 48 } },
        { type: 'ImageView', text: '', label: 'Create', identifier: 'com.instagram.android:id/action_bar_left_button', coordinates: { x: 0, y: 83, width: 127, height: 147 } },
      ],
      post_picker: [
        { type: 'TextView', text: 'REEL', label: 'REEL', identifier: 'com.instagram.android:id/cam_dest_clips', coordinates: { x: 826, y: 2088, width: 164, height: 93 } },
      ],
      keep_draft_modal: [
        { type: 'TextView', text: 'Keep editing your draft?', coordinates: { x: 300, y: 1100, width: 480, height: 80 } },
        { type: 'Button', text: 'Keep editing', label: 'Keep editing', coordinates: { x: 300, y: 1450, width: 480, height: 80 } },
        { type: 'Button', text: 'Start new video', label: 'Start new video', coordinates: { x: 300, y: 1580, width: 480, height: 80 } },
      ],
      reel_picker: [
        { type: 'TextView', text: 'POST', label: 'POST', identifier: 'com.instagram.android:id/cam_dest_feed', coordinates: { x: 400, y: 2088, width: 160, height: 93 } },
        { type: 'Button', text: '', label: 'Open camera', identifier: 'com.instagram.android:id/gallery_grid_item_thumbnail', coordinates: { x: 5, y: 511, width: 353, height: 627 } },
        { type: 'Button', text: '', label: 'Unselected Video thumbnail created on December 13, 2026', identifier: 'com.instagram.android:id/gallery_grid_item_thumbnail', coordinates: { x: 5, y: 1775, width: 353, height: 439 } },
      ],
      editor_with_sheet: [
        { type: 'Button', text: '', label: 'Close sheet', identifier: 'com.instagram.android:id/compose_bottom_sheet_container', coordinates: { x: 0, y: 0, width: 1080, height: 1551 } },
        { type: 'Button', text: 'Next', label: 'Next', identifier: 'com.instagram.android:id/clips_right_action_button', coordinates: { x: 837, y: 2091, width: 211, height: 123 } },
      ],
      editor_clean: [
        { type: 'Button', text: 'Next', label: 'Next', identifier: 'com.instagram.android:id/clips_right_action_button', coordinates: { x: 837, y: 2091, width: 211, height: 123 } },
      ],
      new_reel_reuse_popup: [
        { type: 'Button', text: 'OK', label: 'OK', identifier: 'com.instagram.android:id/bb_primary_action_container', coordinates: { x: 42, y: 1864, width: 996, height: 116 } },
        { type: 'EditText', text: '', label: 'Write a caption', identifier: 'com.instagram.android:id/caption_input_text_view', coordinates: { x: 42, y: 1045, width: 996, height: 126 } },
      ],
      new_reel_caption: [
        { type: 'EditText', text: '', label: 'Write a caption', identifier: 'com.instagram.android:id/caption_input_text_view', coordinates: { x: 42, y: 1045, width: 996, height: 126 } },
        { type: 'Button', text: 'Next', label: 'Next', identifier: 'com.instagram.android:id/share_button', coordinates: { x: 561, y: 2045, width: 477, height: 116 } },
      ],
      new_reel_captioned: [
        { type: 'EditText', text: 'This is how to style the Odette Oversized Shirt in Black', label: 'Write a caption', identifier: 'com.instagram.android:id/caption_input_text_view', coordinates: { x: 42, y: 1045, width: 996, height: 126 } },
        { type: 'Button', text: 'Next', label: 'Next', identifier: 'com.instagram.android:id/share_button', coordinates: { x: 561, y: 2045, width: 477, height: 116 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.instagram.com/reel/Cxyz123/', coordinates: { x: 100, y: 300, width: 500, height: 60 } },
        { type: 'Button', text: '', label: 'Comment', identifier: 'com.instagram.android:id/row_feed_button_comment', coordinates: { x: 162, y: 1748, width: 63, height: 121 } },
      ],
      comment_sheet: [
        { type: 'EditText', text: '', identifier: 'com.instagram.android:id/layout_comment_thread_edittext_multiline', coordinates: { x: 148, y: 2109, width: 685, height: 95 } },
      ],
      comment_typed: [
        { type: 'EditText', text: 'Shopee: https://shopee.co.id/...', identifier: 'com.instagram.android:id/layout_comment_thread_edittext_multiline', coordinates: { x: 148, y: 1269, width: 685, height: 95 } },
        { type: 'ImageView', text: '', label: 'Post', identifier: 'com.instagram.android:id/layout_comment_thread_post_button_icon', coordinates: { x: 911, y: 1280, width: 121, height: 74 } },
      ],
      comment_done: [
        { type: 'TextView', text: 'sliceoflivou', coordinates: { x: 80, y: 200, width: 200, height: 40 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'home') stage = 'post_picker'
        else if (stage === 'post_picker') stage = 'keep_draft_modal'
        else if (stage === 'keep_draft_modal') stage = 'reel_picker'
        else if (stage === 'reel_picker') {
          expect(y).toBeGreaterThan(1500)
          stage = 'editor_with_sheet'
        } else if (stage === 'editor_with_sheet') stage = 'editor_clean'
        else if (stage === 'editor_clean') stage = 'new_reel_reuse_popup'
        else if (stage === 'new_reel_reuse_popup') stage = 'new_reel_caption'
        else if (stage === 'new_reel_captioned') stage = 'published'
        else if (stage === 'published') stage = 'comment_sheet'
        else if (stage === 'comment_typed') stage = 'comment_done'
      }
      if (toolName === 'mobile_type_keys') {
        typed.push(String(args.text ?? ''))
        if (stage === 'new_reel_caption') stage = 'new_reel_captioned'
        else if (stage === 'comment_sheet') stage = 'comment_typed'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(
      makeJob('instagram', { commentText: 'Link Shopee: https://shopee.co.id/odette' }),
      makeStaged(),
    )
    expect(typed).toEqual([
      'This is how to style the Odette Oversized Shirt in Black',
      'Link Shopee: https://shopee.co.id/odette',
    ])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/reel/Cxyz123/',
        commentOutcome: expect.objectContaining({ status: 'posted' }),
      }),
    )
  })

  it('classifies Instagram "Sharing to Reels..." feed as published, avoids stranger share/comment buttons, and comments via profile tab', async () => {
    let stage = 'home'
    let tappedStrangerShare = false
    let tappedStrangerComment = false
    const typed: string[] = []

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'ImageView', text: '', label: 'Create', identifier: 'com.instagram.android:id/action_bar_left_button', coordinates: { x: 0, y: 83, width: 127, height: 147 } },
      ],
      reel_picker: [
        { type: 'TextView', text: 'REEL', label: 'REEL', identifier: 'com.instagram.android:id/cam_dest_clips', coordinates: { x: 826, y: 2088, width: 164, height: 93 } },
      ],
      reel_gallery: [
        { type: 'Button', text: '', label: 'Unselected Video thumbnail', identifier: 'com.instagram.android:id/gallery_grid_item_thumbnail', coordinates: { x: 5, y: 1775, width: 353, height: 439 } },
      ],
      new_reel_captioned: [
        { type: 'EditText', text: '', label: 'Write a caption', identifier: 'com.instagram.android:id/caption_input_text_view', coordinates: { x: 42, y: 1045, width: 996, height: 126 } },
        { type: 'Button', text: 'Next', label: 'Next', identifier: 'com.instagram.android:id/share_button', coordinates: { x: 561, y: 2045, width: 477, height: 116 } },
      ],
      reels_feed_sharing: [
        { type: 'TextView', text: 'Sharing to Reels...', coordinates: { x: 180, y: 1960, width: 500, height: 60 } },
        { type: 'Button', text: '', label: 'Share', identifier: 'com.instagram.android:id/row_feed_button_share', coordinates: { x: 940, y: 1680, width: 100, height: 100 } },
        { type: 'Button', text: '', label: 'Comment', identifier: 'com.instagram.android:id/comment_button', coordinates: { x: 943, y: 1535, width: 116, height: 116 } },
        { type: 'FrameLayout', text: '', label: 'Reels', identifier: 'com.instagram.android:id/clips_tab', coordinates: { x: 250, y: 2150, width: 120, height: 100 } },
        { type: 'FrameLayout', text: '', label: 'Profile', identifier: 'com.instagram.android:id/profile_tab', coordinates: { x: 920, y: 2150, width: 120, height: 100 } },
      ],
      profile_home: [
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.instagram.android:id/action_bar_title', coordinates: { x: 100, y: 120, width: 250, height: 50 } },
        { type: 'ImageView', text: '', label: 'Reels', identifier: 'com.instagram.android:id/profile_tab_icon_view', selected: false, coordinates: { x: 270, y: 1127, width: 270, height: 126 } },
        { type: 'Button', text: '', label: 'Old grid post', identifier: 'com.instagram.android:id/image_button', coordinates: { x: 50, y: 1400, width: 320, height: 480 } },
      ],
      profile_reels_tab: [
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.instagram.android:id/action_bar_title', coordinates: { x: 100, y: 120, width: 250, height: 50 } },
        { type: 'ImageView', text: '', label: 'Reels', identifier: 'com.instagram.android:id/profile_tab_icon_view', selected: true, coordinates: { x: 270, y: 1127, width: 270, height: 126 } },
        { type: 'ImageView', text: '', label: 'Drafts', identifier: 'com.instagram.android:id/drafts_thumbnail', coordinates: { x: 0, y: 1300, width: 356, height: 540 } },
        { type: 'ImageView', text: '', label: 'Reel by sliceoflivou', identifier: 'com.instagram.android:id/preview_clip_thumbnail', coordinates: { x: 362, y: 1300, width: 356, height: 540 } },
      ],
      own_post: [
        { type: 'Button', text: '', label: 'Comment', identifier: 'com.instagram.android:id/row_feed_button_comment', coordinates: { x: 162, y: 1748, width: 63, height: 121 } },
      ],
      comment_sheet: [
        { type: 'EditText', text: '', identifier: 'com.instagram.android:id/layout_comment_thread_edittext_multiline', coordinates: { x: 148, y: 2109, width: 685, height: 95 } },
      ],
      comment_typed: [
        { type: 'EditText', text: 'Link Shopee: https://shopee.co.id/odette', identifier: 'com.instagram.android:id/layout_comment_thread_edittext_multiline', coordinates: { x: 148, y: 1269, width: 685, height: 95 } },
        { type: 'ImageView', text: '', label: 'Post', identifier: 'com.instagram.android:id/layout_comment_thread_post_button_icon', coordinates: { x: 911, y: 1280, width: 121, height: 74 } },
      ],
      comment_done: [
        { type: 'TextView', text: 'sliceoflivou', identifier: 'com.instagram.android:id/action_bar_title', coordinates: { x: 100, y: 120, width: 250, height: 50 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        if (stage === 'home') {
          stage = 'reel_picker'
        } else if (stage === 'reel_picker') {
          stage = 'reel_gallery'
        } else if (stage === 'reel_gallery') {
          stage = 'new_reel_captioned'
        } else if (stage === 'new_reel_captioned') {
          stage = 'reels_feed_sharing'
        } else if (stage === 'reels_feed_sharing') {
          if (y > 1600 && y < 1800) tappedStrangerShare = true
          if (y > 1450 && y <= 1650) tappedStrangerComment = true
          if (x > 850 && y > 2050) stage = 'profile_home'
        } else if (stage === 'profile_home') {
          expect(y).toBeGreaterThan(1100)
          expect(y).toBeLessThan(1260)
          stage = 'profile_reels_tab'
        } else if (stage === 'profile_reels_tab') {
          expect(x).toBeGreaterThan(360)
          stage = 'own_post'
        } else if (stage === 'own_post') {
          stage = 'comment_sheet'
        } else if (stage === 'comment_typed') {
          stage = 'comment_done'
        }
      }
      if (toolName === 'mobile_type_keys') {
        typed.push(String(args.text ?? ''))
        if (stage === 'comment_sheet') stage = 'comment_typed'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(
      makeJob('instagram', { caption: '', commentText: 'Link Shopee: https://shopee.co.id/odette' }),
      makeStaged(),
    )
    expect(tappedStrangerShare).toBe(false)
    expect(tappedStrangerComment).toBe(false)
    expect(typed).toEqual(['Link Shopee: https://shopee.co.id/odette'])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/sliceoflivou/',
        commentOutcome: expect.objectContaining({ status: 'posted' }),
      }),
    )
  })

  it('retries Shopee Live & Video tab tap when cold-start leaves app on Beranda and switches from Semua to Video tab before ll_check', async () => {
    let stage: string = 'home_first_attempt'
    let homeTabTaps = 0
    const galleryOrder: string[] = []

    const screenMap: Record<string, unknown[]> = {
      home_first_attempt: [
        { type: 'RecyclerView', text: '', identifier: 'com.shopee.id:id/homepage_main_recycler', coordinates: { x: 0, y: 300, width: 1080, height: 1600 } },
        { type: 'ImageView', text: '', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
        { type: 'TextView', text: 'Beranda', label: 'Beranda', identifier: 'com.shopee.id:id/title', coordinates: { x: 80, y: 2175, width: 120, height: 36 } },
      ],
      live_and_video: [
        { type: 'ImageView', text: '', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
        { type: 'TextView', text: 'Untuk Anda', coordinates: { x: 400, y: 110, width: 280, height: 50 } },
        { type: 'ViewGroup', text: '', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera_screen: [
        { type: 'LinearLayout', text: 'Galeri', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery_semua_with_check: [
        { type: 'TextView', text: 'Semua', selected: true, coordinates: { x: 0, y: 233, width: 360, height: 116 } },
        { type: 'TextView', text: 'Video', label: 'Video', selected: false, coordinates: { x: 360, y: 233, width: 360, height: 116 } },
        { type: 'LinearLayout', text: '', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 443, y: 623, width: 95, height: 95 } },
      ],
      gallery_video_tab: [
        { type: 'TextView', text: 'Semua', selected: false, coordinates: { x: 0, y: 233, width: 360, height: 116 } },
        { type: 'TextView', text: 'Video', label: 'Video', selected: true, coordinates: { x: 360, y: 233, width: 360, height: 116 } },
        { type: 'LinearLayout', text: '', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 443, y: 623, width: 95, height: 95 } },
      ],
      gallery_picked: [
        { type: 'TextView', text: 'Lanjutkan (1)', identifier: 'com.shopee.id:id/tv_pick_top_next', coordinates: { x: 765, y: 1886, width: 283, height: 74 } },
      ],
      posting: [
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://shopee.co.id/video/555', coordinates: { x: 100, y: 500, width: 500, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'home_first_attempt') {
          homeTabTaps += 1
          if (homeTabTaps >= 2) stage = 'live_and_video'
        } else if (stage === 'live_and_video') stage = 'camera_screen'
        else if (stage === 'camera_screen') stage = 'gallery_semua_with_check'
        else if (stage === 'gallery_semua_with_check') {
          galleryOrder.push(y < 450 ? 'video_tab' : 'll_check')
          stage = 'gallery_video_tab'
        } else if (stage === 'gallery_video_tab') {
          galleryOrder.push(y < 450 ? 'video_tab' : 'll_check')
          stage = 'gallery_picked'
        } else if (stage === 'gallery_picked') stage = 'posting'
        else if (stage === 'posting') stage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('shopee', { caption: '', productNames: [] }), makeStaged())
    expect(homeTabTaps).toBe(2)
    expect(galleryOrder).toEqual(['video_tab', 'll_check'])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://shopee.co.id/video/555',
      }),
    )
  })

  it('ignores non-EditText :id/desc on TikTok For You, retries osa create button, and selects calibrated Videos tab before p29', async () => {
    let stage = 'for_you_first'
    let osaTaps = 0
    const order: string[] = []
    const typed: string[] = []

    const screenMap: Record<string, unknown[]> = {
      for_you_first: [
        { type: 'TextView', text: 'For You', label: 'For You', coordinates: { x: 640, y: 120, width: 180, height: 60 } },
        { type: 'TextView', text: 'Video description on feed', identifier: 'com.ss.android.ugc.trill:id/desc', coordinates: { x: 40, y: 1850, width: 700, height: 80 } },
        { type: 'Button', text: '', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker_all: [
        { type: 'FrameLayout', text: '', label: 'Videos', selected: false, coordinates: { x: 246, y: 209, width: 247, height: 118 } },
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      picker_videos: [
        { type: 'FrameLayout', text: '', label: 'Videos', selected: true, coordinates: { x: 246, y: 209, width: 247, height: 118 } },
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      post_screen: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      post_captioned: [
        { type: 'EditText', text: 'Caption ok', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000099', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'for_you_first') {
          osaTaps += 1
          if (osaTaps >= 2) stage = 'picker_all'
        } else if (stage === 'picker_all') {
          order.push(y < 300 ? 'videos_tab' : 'p29')
          stage = 'picker_videos'
        } else if (stage === 'picker_videos') {
          order.push(y < 300 ? 'videos_tab' : 'p29')
          stage = 'post_screen'
        } else if (stage === 'post_captioned') {
          stage = 'published'
        }
      }
      if (toolName === 'mobile_type_keys') {
        typed.push(String(args.text ?? ''))
        if (stage === 'post_screen') stage = 'post_captioned'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const calibration: MobileCalibrationConfig = {
      version: 6,
      updatedAt: '2026-12-13T00:00:00.000Z',
      platforms: {
        tiktok: { updatedAt: '2026-12-13T00:00:00.000Z', roles: { gallery: ['exact:Videos'] } },
      },
    }
    const driver = createDefaultMobileMcpUploadDriver(invoker, {
      stepDelayMs: 0,
      stepJitterMs: 0,
      getCalibration: () => calibration,
    })
    const res = await driver(makeJob('tiktok', { caption: 'Caption ok', productNames: [] }), makeStaged())
    expect(osaTaps).toBe(2)
    expect(order).toEqual(['videos_tab', 'p29'])
    expect(typed).toEqual(['Caption ok'])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000099',
      }),
    )
    expect(res.outcome === 'published' ? res.cartAttached : undefined).toBeUndefined()
  })

  it('skips invisible modal tap when TikTok button_add_product navigates directly to edit_anchor_add_button', async () => {
    let stage = 'home'
    let tappedRatioModal = false

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'Button', text: '', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker_videos: [
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      post_initial: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Link', label: 'Link', identifier: 'com.ss.android.ugc.trill:id/e20', coordinates: { x: 0, y: 1203, width: 1080, height: 132 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      link_sheet: [
        { type: 'TextView', text: 'Product', identifier: 'com.ss.android.ugc.trill:id/tv_anchor', coordinates: { x: 173, y: 1855, width: 765, height: 50 } },
      ],
      showcase_initial: [
        { type: 'EditText', text: '', coordinates: { x: 126, y: 264, width: 912, height: 47 } },
      ],
      showcase_search_focus: [
        { type: 'EditText', text: '', coordinates: { x: 205, y: 128, width: 833, height: 47 } },
      ],
      showcase_results: [
        { type: 'ViewGroup', text: '', label: 'button_add_product', coordinates: { x: 744, y: 553, width: 294, height: 84 } },
      ],
      edit_anchor: [
        { type: 'EditText', text: 'LIVOU - Odette Oversized Shirt', label: 'edit_anchor_name_input', coordinates: { x: 42, y: 906, width: 972, height: 47 } },
        { type: 'ViewGroup', text: '', label: ' edit_anchor_add_button', coordinates: { x: 42, y: 2046, width: 996, height: 126 } },
      ],
      post_with_product: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000100', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        if (x === 540 && y === 1261) tappedRatioModal = true
        if (stage === 'home') stage = 'picker_videos'
        else if (stage === 'picker_videos') stage = 'post_initial'
        else if (stage === 'post_initial') stage = 'link_sheet'
        else if (stage === 'link_sheet') stage = 'showcase_initial'
        else if (stage === 'showcase_initial') stage = 'showcase_search_focus'
        else if (stage === 'showcase_results') stage = 'edit_anchor'
        else if (stage === 'edit_anchor') stage = 'post_with_product'
        else if (stage === 'post_with_product') stage = 'published'
      }
      if (toolName === 'mobile_type_keys') {
        if (stage === 'showcase_search_focus') stage = 'showcase_results'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('tiktok', { caption: '', productNames: ['Odette Oversized Shirt'] }), makeStaged())
    expect(tappedRatioModal).toBe(false)
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000100',
      }),
    )
  })

  it('ignores For You creator @user_avatar & long_press_layout, ignores picker Get description ideas & POST yn3, ignores Editor Share, and taps Link (not Everyone can view this post)', async () => {
    let stage = 'for_you'
    let tappedEveryone = false
    const typed: string[] = []

    const screenMap: Record<string, unknown[]> = {
      for_you: [
        { type: 'TextView', text: 'For You', label: 'For You', coordinates: { x: 640, y: 120, width: 180, height: 60 } },
        { type: 'ImageView', text: '', label: 'creator ig: @vanessadrmwn profile', identifier: 'com.ss.android.ugc.trill:id/user_avatar', coordinates: { x: 942, y: 1131, width: 117, height: 117 } },
        { type: 'View', text: '', label: 'Video', identifier: 'com.ss.android.ugc.trill:id/long_press_layout', coordinates: { x: 0, y: 0, width: 1080, height: 2085 } },
        { type: 'Button', text: '', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker_videos_next1: [
        { type: 'FrameLayout', text: '', label: 'Videos', selected: true, coordinates: { x: 246, y: 209, width: 247, height: 118 } },
        { type: 'ImageView', text: '', label: 'Get description ideas', coordinates: { x: 925, y: 127, width: 37, height: 37 } },
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
        { type: 'TextView', text: 'POST', identifier: 'com.ss.android.ugc.trill:id/yn3', coordinates: { x: 453, y: 2085, width: 175, height: 118 } },
      ],
      picker_selected_next1: [
        { type: 'ImageView', text: '', label: 'Get description ideas', coordinates: { x: 925, y: 127, width: 37, height: 37 } },
        { type: 'ImageView', text: '', label: '', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
        { type: 'TextView', text: 'Next (1)', coordinates: { x: 640, y: 2056, width: 398, height: 116 } },
        { type: 'TextView', text: 'POST', identifier: 'com.ss.android.ugc.trill:id/yn3', coordinates: { x: 453, y: 2085, width: 175, height: 118 } },
      ],
      editor: [
        { type: 'Button', text: '', label: 'Share', coordinates: { x: 933, y: 316, width: 147, height: 137 } },
        { type: 'LinearLayout', text: '', identifier: 'com.ss.android.ugc.trill:id/q5i', coordinates: { x: 205, y: 2091, width: 843, height: 116 } },
        { type: 'TextView', text: 'Next', identifier: 'com.ss.android.ugc.trill:id/q5k', coordinates: { x: 579, y: 2122, width: 94, height: 53 } },
      ],
      post_initial: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: '', label: 'Everyone can view this post', identifier: 'com.ss.android.ugc.trill:id/e20', coordinates: { x: 0, y: 1066, width: 1080, height: 132 } },
        { type: 'TextView', text: 'Everyone can view this post', identifier: 'com.ss.android.ugc.trill:id/zyf', coordinates: { x: 115, y: 1107, width: 517, height: 50 } },
        { type: 'Button', text: '', label: 'Link', identifier: 'com.ss.android.ugc.trill:id/e20', coordinates: { x: 0, y: 1203, width: 1080, height: 132 } },
        { type: 'TextView', text: 'Share', identifier: 'com.ss.android.ugc.trill:id/wid', coordinates: { x: 115, y: 1655, width: 116, height: 53 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      link_sheet: [
        { type: 'TextView', text: 'Product', identifier: 'com.ss.android.ugc.trill:id/tv_anchor', coordinates: { x: 173, y: 1855, width: 765, height: 50 } },
      ],
      showcase_initial: [{ type: 'EditText', text: '', coordinates: { x: 126, y: 264, width: 912, height: 47 } }],
      showcase_search: [{ type: 'EditText', text: '', coordinates: { x: 205, y: 128, width: 833, height: 47 } }],
      showcase_results: [
        { type: 'ViewGroup', text: '', label: 'button_add_product', coordinates: { x: 744, y: 553, width: 294, height: 84 } },
      ],
      edit_anchor: [
        { type: 'EditText', text: 'LIVOU - Odette Oversized Shirt', label: 'edit_anchor_name_input', coordinates: { x: 42, y: 906, width: 972, height: 47 } },
        { type: 'ViewGroup', text: '', label: ' edit_anchor_add_button', coordinates: { x: 42, y: 2046, width: 996, height: 126 } },
      ],
      post_with_product: [
        { type: 'EditText', text: '', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      post_captioned: [
        { type: 'EditText', text: 'Caption ok', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000101', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'for_you') stage = 'picker_videos_next1'
        else if (stage === 'picker_videos_next1') stage = 'picker_selected_next1'
        else if (stage === 'picker_selected_next1') stage = 'editor'
        else if (stage === 'editor') stage = 'post_initial'
        else if (stage === 'post_initial') {
          if (y < 1200) tappedEveryone = true
          else stage = 'link_sheet'
        } else if (stage === 'link_sheet') stage = 'showcase_initial'
        else if (stage === 'showcase_initial') stage = 'showcase_search'
        else if (stage === 'showcase_results') stage = 'edit_anchor'
        else if (stage === 'edit_anchor') stage = 'post_with_product'
        else if (stage === 'post_captioned') stage = 'published'
      }
      if (toolName === 'mobile_type_keys') {
        typed.push(String(args.text ?? ''))
        if (stage === 'showcase_search') stage = 'showcase_results'
        else if (stage === 'post_with_product') stage = 'post_captioned'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const calibration: MobileCalibrationConfig = {
      version: 7,
      updatedAt: '2026-12-13T13:39:56.504Z',
      platforms: { tiktok: { updatedAt: '2026-12-13T13:39:56.504Z', roles: { gallery: ['exact:Videos'] } } },
    }
    const driver = createDefaultMobileMcpUploadDriver(invoker, {
      stepDelayMs: 0,
      stepJitterMs: 0,
      getCalibration: () => calibration,
    })
    const res = await driver(
      makeJob('tiktok', { caption: 'Caption ok', productNames: ['Odette Oversized Shirt'] }),
      makeStaged(),
    )
    expect(tappedEveryone).toBe(false)
    expect(typed).toEqual(['Odette Oversized Shirt', 'Caption ok'])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000101',
      }),
    )
  })

  it('ignores generic promo text ("Buat", "Star+", "+") on Shopee Beranda when tab_bar_button_video_and_live is absent', async () => {
    const screenMap = {
      beranda_promo: [
        { type: 'RecyclerView', text: '', identifier: 'com.shopee.id:id/homepage_main_recycler', coordinates: { x: 0, y: 300, width: 1080, height: 1600 } },
        { type: 'TextView', text: 'Buat Kamu Promo 99%', coordinates: { x: 100, y: 500, width: 400, height: 60 } },
        { type: 'TextView', text: 'Star+', coordinates: { x: 580, y: 1200, width: 120, height: 40 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap.beranda_promo) }] }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('shopee', { caption: '', productNames: [] }), makeStaged())
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'failed',
        failureCode: 'create_entry_not_found',
      }),
    )
  })

  it('prefers { x, y } coordinate taps over stale { ref } and falls back to { ref } only when coordinates are missing', async () => {
    const tapArgs: Record<string, unknown>[] = []
    let stage = 'home'
    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (stage === 'home') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify([
                  {
                    ref: '@e10',
                    type: 'Button',
                    label: 'Create',
                    identifier: 'com.ss.android.ugc.trill:id/osa',
                    coordinates: { x: 432, y: 2085, width: 216, height: 129 },
                  },
                ]),
              },
            ],
          }
        }
        if (stage === 'picker') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify([
                  {
                    ref: '@e50',
                    type: 'ImageView',
                    identifier: 'com.ss.android.ugc.trill:id/p29',
                    coordinates: { x: 0, y: 400, width: 200, height: 200 },
                  },
                ]),
              },
            ],
          }
        }
        if (stage === 'no_coords_post') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify([
                  {
                    ref: '@e99',
                    type: 'Button',
                    text: 'Post',
                    identifier: 'com.ss.android.ugc.trill:id/tr0',
                  },
                ]),
              },
            ],
          }
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify([
                {
                  ref: '@e100',
                  type: 'TextView',
                  text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000201',
                },
              ]),
            },
          ],
        }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        tapArgs.push(args)
        if (stage === 'home') stage = 'picker'
        else if (stage === 'picker') stage = 'no_coords_post'
        else if (stage === 'no_coords_post') stage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('tiktok', { caption: '', productNames: [] }), makeStaged())
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000201',
      }),
    )
    expect(tapArgs).toEqual([{ x: 540, y: 2150 }, { x: 100, y: 500 }, { ref: '@e99' }])
  })

  it('automatically dismisses Android contacts permission dialog without calibration overrides', async () => {
    const tapCoords: Array<{ x: number; y: number }> = []
    let stage = 'permission_dialog'

    const screenMap: Record<string, unknown[]> = {
      permission_dialog: [
        { type: 'TextView', text: 'Allow TikTok to access your contacts?', coordinates: { x: 80, y: 1700, width: 920, height: 80 } },
        {
          ref: '@e1',
          type: 'Button',
          text: 'Don’t allow',
          identifier: 'com.android.permissioncontroller:id/permission_deny_button',
          coordinates: { x: 100, y: 2050, width: 880, height: 100 },
        },
      ],
      home: [
        { type: 'Button', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker: [
        { type: 'ImageView', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      post: [
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000202', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        tapCoords.push({ x: Number(args.x ?? 0), y: Number(args.y ?? 0) })
        if (stage === 'permission_dialog') stage = 'home'
        else if (stage === 'home') stage = 'picker'
        else if (stage === 'picker') stage = 'post'
        else if (stage === 'post') stage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(makeJob('tiktok', { caption: '', productNames: [] }), makeStaged())
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000202',
      }),
    )
    expect(tapCoords[0]).toEqual({ x: 540, y: 2100 })
  })

  it('waits through bare video preview dump after gallery Next until TikTok Editor Next (q5i/q5k) appears and reaches Post', async () => {
    let stage = 'home'
    let editorWaitPoll = 0

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'Button', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker: [
        { type: 'ImageView', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      picker_selected: [
        { type: 'Button', text: 'Next', identifier: 'com.ss.android.ugc.trill:id/q5b', coordinates: { x: 550, y: 2056, width: 488, height: 116 } },
      ],
      editor_loading_bare_preview: [
        { type: 'FrameLayout', identifier: 'com.ss.android.ugc.trill:id/zkt', coordinates: { x: 0, y: 147, width: 1080, height: 1920 } },
      ],
      editor_ready: [
        { type: 'LinearLayout', identifier: 'com.ss.android.ugc.trill:id/q5i', coordinates: { x: 205, y: 2091, width: 843, height: 116 } },
        { type: 'TextView', text: 'Next', identifier: 'com.ss.android.ugc.trill:id/q5k', coordinates: { x: 579, y: 2122, width: 94, height: 53 } },
      ],
      post: [
        { type: 'EditText', identifier: 'com.ss.android.ugc.trill:id/hhq', coordinates: { x: 42, y: 221, width: 639, height: 410 } },
        { type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000203', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (stage === 'editor_loading_bare_preview') {
          editorWaitPoll += 1
          if (editorWaitPoll >= 2) stage = 'editor_ready'
        }
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        if (stage === 'home') stage = 'picker'
        else if (stage === 'picker') stage = 'picker_selected'
        else if (stage === 'picker_selected') stage = 'editor_loading_bare_preview'
        else if (stage === 'editor_ready') stage = 'post'
        else if (stage === 'post') stage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), { stepDelayMs: 1, stepJitterMs: 0 })
      let finished = false
      const promise = driver(
        makeJob('tiktok', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 30 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(editorWaitPoll).toBeGreaterThanOrEqual(2)
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000203',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts cleanly with create_entry_not_found and never taps dfpluginshopee7 Live viewer nodes if topRight create stays on Live feed', async () => {
    const tappedCoords: Array<{ x: number; y: number }> = []
    let stage = 'beranda'

    const screenMap: Record<string, unknown[]> = {
      beranda: [
        { type: 'RecyclerView', identifier: 'com.shopee.id:id/homepage_main_recycler', coordinates: { x: 0, y: 0, width: 1080, height: 2083 } },
        { type: 'ImageView', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'FrameLayout', identifier: 'com.shopee.id.dfpluginshopee7:id/live_room_in_video_feed_0', coordinates: { x: 0, y: 0, width: 1080, height: 2214 } },
        { type: 'TextView', text: 'Keranjang produk bagus', identifier: 'com.shopee.id.dfpluginshopee7:id/tv_message', coordinates: { x: 53, y: 1514, width: 600, height: 40 } },
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
        { type: 'ImageView', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const coord = { x: Number(args.x ?? 0), y: Number(args.y ?? 0) }
        tappedCoords.push(coord)
        if (stage === 'beranda') stage = 'live_feed'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
    const res = await driver(
      makeJob('shopee', { caption: '', productNames: ['Odette Oversized Shirt'] }),
      makeStaged(),
    )
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'failed',
        failureCode: 'create_entry_not_found',
      }),
    )
    expect(tappedCoords.some((c) => c.x === 353 && c.y === 1534)).toBe(false)
  })

  it('waits through white RN loading screens after tapping Tambah Produk until Shopee EditText renders and finishes posting', async () => {
    let stage = 'home'
    let searchPollCount = 0

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery_videos: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      gallery_selected: [
        { type: 'TextView', text: 'Lanjutkan (1)', identifier: 'com.shopee.id:id/tv_pick_top_next', coordinates: { x: 765, y: 1886, width: 283, height: 74 } },
      ],
      editor: [
        { type: 'TextView', text: 'Lanjutkan', identifier: 'com.shopee.id:id/tv_compress', coordinates: { x: 803, y: 2072, width: 224, height: 74 } },
      ],
      posting_initial: [
        { type: 'TextView', text: 'Tambah Produk', identifier: 'com.shopee.id.dfpluginshopee16:id/tv_add_product_title', coordinates: { x: 100, y: 700, width: 800, height: 60 } },
        { type: 'EditText', text: '', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 340, y: 250, width: 680, height: 320 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      product_picker_loading: [],
      product_picker_ready: [
        { type: 'EditText', text: '', coordinates: { x: 126, y: 240, width: 886, height: 56 } },
      ],
      product_picker_results: [
        { type: 'TextView', text: 'LIVOU - Odette Oversized Shirt', coordinates: { x: 295, y: 800, width: 700, height: 60 } },
        { type: 'TextView', text: 'Tambah', coordinates: { x: 857, y: 810, width: 135, height: 42 } },
      ],
      edit_product_sheet: [
        { type: 'TextView', text: 'Selesai', coordinates: { x: 472, y: 2109, width: 137, height: 53 } },
      ],
      posting_with_product: [
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Berhasil terunggah https://shopee.co.id/sliceoflivou/video/1', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (stage === 'product_picker_loading') {
          searchPollCount += 1
          if (searchPollCount >= 3) stage = 'product_picker_ready'
        }
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        if (stage === 'home') stage = 'live_feed'
        else if (stage === 'live_feed') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery_videos'
        else if (stage === 'gallery_videos') stage = 'gallery_selected'
        else if (stage === 'gallery_selected') stage = 'editor'
        else if (stage === 'editor') stage = 'posting_initial'
        else if (stage === 'posting_initial') stage = 'product_picker_loading'
        else if (stage === 'product_picker_results') stage = 'edit_product_sheet'
        else if (stage === 'edit_product_sheet') stage = 'posting_with_product'
        else if (stage === 'posting_with_product') stage = 'published'
      }
      if (toolName === 'mobile_type_keys') {
        if (stage === 'product_picker_ready') stage = 'product_picker_results'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), { stepDelayMs: 1, stepJitterMs: 0 })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: ['Odette Oversized Shirt'] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(searchPollCount).toBeGreaterThanOrEqual(3)
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://shopee.co.id/sliceoflivou/video/1',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-checks Shopee post-publish screen after longer delay so delayed composer dismissal confirms published without false-matching Live share/kirim nodes', async () => {
    let stage = 'home'
    let postPublishChecks = 0
    let publishTapCount = 0

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      posting: [
        { type: 'TextView', text: 'Bagikan videomu ke Facebook!', identifier: 'com.shopee.id.dfpluginshopee16:id/tv_facebook_share_tip', coordinates: { x: 465, y: 1520, width: 599, height: 89 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      live_feed_after_post: [
        { type: 'FrameLayout', identifier: 'com.shopee.id.dfpluginshopee7:id/live_room_in_video_feed_0', coordinates: { x: 0, y: 0, width: 1080, height: 2214 } },
        { type: 'TextView', text: 'kirim kak, bagikan linknya', identifier: 'com.shopee.id.dfpluginshopee7:id/tv_message', coordinates: { x: 53, y: 1514, width: 600, height: 40 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/sp_bottom_tab_layout', coordinates: { x: 0, y: 2083, width: 1080, height: 131 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (stage === 'posting_transitioning') {
          postPublishChecks += 1
          if (postPublishChecks === 1) {
            return { content: [{ type: 'text', text: JSON.stringify(screenMap.posting) }] }
          }
          stage = 'live_feed_after_post'
          return { content: [{ type: 'text', text: JSON.stringify(screenMap.live_feed_after_post) }] }
        }
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'home') stage = 'live_feed'
        else if (stage === 'live_feed') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery'
        else if (stage === 'gallery') stage = 'posting'
        else if (stage === 'posting' && y > 2000) {
          publishTapCount += 1
          stage = 'posting_transitioning'
        }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), { stepDelayMs: 1, stepJitterMs: 0 })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(publishTapCount).toBe(1)
      expect(postPublishChecks).toBe(2)
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://shopee.co.id/sliceoflivou',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('still returns uncertain without double-tapping Posting if Shopee btn_post stays visible after post-publish re-check', async () => {
    let stage = 'home'
    let publishTapCount = 0

    const postingScreen = [
      { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
    ]
    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      posting: postingScreen,
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? postingScreen) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const y = Number(args.y ?? 0)
        if (stage === 'home') stage = 'live_feed'
        else if (stage === 'live_feed') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery'
        else if (stage === 'gallery') stage = 'posting'
        else if (stage === 'posting' && y > 2000) {
          publishTapCount += 1
        }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), { stepDelayMs: 1, stepJitterMs: 0 })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(publishTapCount).toBe(1)
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'uncertain',
          failureCode: 'publish_outcome_uncertain',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('blurs Shopee et_caption via neutral ll_title_layout tap and waits for adjustResize btn_post to return to bottom before tapping Posting', async () => {
    let stage = 'home'
    const tapCoords: Array<{ x: number; y: number }> = []
    let backCount = 0

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      posting_initial: [
        { type: 'RelativeLayout', identifier: 'com.shopee.id.dfpluginshopee16:id/ll_title_layout', coordinates: { x: 0, y: 83, width: 1080, height: 116 } },
        { type: 'EditText', text: '', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      posting_keyboard_up: [
        { type: 'RelativeLayout', identifier: 'com.shopee.id.dfpluginshopee16:id/ll_title_layout', coordinates: { x: 0, y: 83, width: 1080, height: 116 } },
        { type: 'EditText', text: 'Caption Shopee', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 1250, width: 856, height: 126 } },
      ],
      posting_keyboard_closed: [
        { type: 'RelativeLayout', identifier: 'com.shopee.id.dfpluginshopee16:id/ll_title_layout', coordinates: { x: 0, y: 83, width: 1080, height: 116 } },
        { type: 'EditText', text: 'Caption Shopee', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 337, y: 243, width: 743, height: 253 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      live_feed_after_post: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/sp_bottom_tab_layout', coordinates: { x: 0, y: 2083, width: 1080, height: 131 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_press_button' && args.button === 'BACK') {
        backCount += 1
        if (stage === 'posting_keyboard_up' && backCount >= 2) {
          stage = 'posting_keyboard_closed'
        }
      }
      if (toolName === 'mobile_type_keys') {
        stage = 'posting_keyboard_up'
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        tapCoords.push({ x, y })
        if (stage === 'home') stage = 'live_feed'
        else if (stage === 'live_feed') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery'
        else if (stage === 'gallery') stage = 'posting_initial'
        else if (stage === 'posting_keyboard_closed' && y > 2000) stage = 'live_feed_after_post'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), {
        stepDelayMs: 1,
        stepJitterMs: 0,
        random: () => 0.5,
      })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: 'Caption Shopee', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(tapCoords).toContainEqual({ x: 540, y: 141 })
      expect(backCount).toBe(2)
      expect(tapCoords[tapCoords.length - 1]).toEqual({ x: 610, y: 2122 })
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://shopee.co.id/sliceoflivou',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('recovers from Shopee Live dump ui timeout by swiping up then tapping proportional top-right create icon and recovers post-publish Live dump ui timeout', async () => {
    let stage = 'home'
    let liveFeedDumpAttempts = 0
    let postPublishDumpAttempts = 0
    const swipes: string[] = []
    const tapCoords: Array<{ x: number; y: number }> = []

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      posting: [
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
      ],
      after_post_settled: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/sp_bottom_tab_layout', coordinates: { x: 0, y: 2083, width: 1080, height: 131 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_get_screen_size') {
        return { content: [{ type: 'text', text: JSON.stringify({ width: 1080, height: 2340 }) }] }
      }
      if (toolName === 'mobile_swipe_on_screen') {
        swipes.push(`${stage}:${String(args.direction ?? '')}`)
        if (stage === 'after_post_live') {
          stage = 'after_post_settled'
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (stage === 'live_feed_busy') {
          liveFeedDumpAttempts += 1
          return {
            isError: true,
            content: [{ type: 'text', text: 'failed to dump UI from device R58M364DQSA: failed to get view hierarchy' }],
          }
        }
        if (stage === 'after_post_live') {
          postPublishDumpAttempts += 1
          return {
            isError: true,
            content: [{ type: 'text', text: 'failed to dump UI from device R58M364DQSA: failed to get view hierarchy' }],
          }
        }
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        tapCoords.push({ x, y })
        if (stage === 'home') stage = 'live_feed_busy'
        else if (stage === 'live_feed_busy' && x > 950 && y < 200) stage = 'camera'
        else if (stage === 'camera') stage = 'gallery'
        else if (stage === 'gallery') stage = 'posting'
        else if (stage === 'posting' && y > 2000) stage = 'after_post_live'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), {
        stepDelayMs: 1,
        stepJitterMs: 0,
        random: () => 0.5,
      })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(liveFeedDumpAttempts).toBe(2)
      expect(postPublishDumpAttempts).toBe(1)
      expect(swipes).toEqual(['live_feed_busy:up', 'after_post_live:up'])
      expect(tapCoords).toContainEqual({ x: 1011, y: 140 })
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://shopee.co.id/sliceoflivou',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('presses HOME before mobile_list_apps, retries list_apps once on transient error, and returns HOME after failed screenshot cleanup', async () => {
    const events: string[] = []
    let listAppsCalls = 0

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_press_button') {
        events.push(`button:${String(args.button ?? '')}`)
        return { content: [{ type: 'text', text: 'ok' }] }
      }
      if (toolName === 'mobile_list_apps') {
        listAppsCalls += 1
        events.push(`list_apps:${listAppsCalls}`)
        if (listAppsCalls === 1) {
          return { isError: true, content: [{ type: 'text', text: 'timeout' }] }
        }
        return { content: [{ type: 'text', text: JSON.stringify([]) }] }
      }
      if (toolName === 'mobile_take_screenshot') {
        events.push('screenshot')
        return { content: [{ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' }] }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), { stepDelayMs: 1, stepJitterMs: 0 })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 20 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(2500)
      }
      const res = await promise
      expect(listAppsCalls).toBe(2)
      expect(res).toEqual(
        expect.objectContaining({
          outcome: 'failed',
          failureCode: 'app_not_installed',
        }),
      )
      expect(events).toEqual(['button:HOME', 'list_apps:1', 'list_apps:2', 'screenshot', 'button:HOME'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('honors live calibration behavior publishTapMode short_press and captures Toast log diagnostic when publish button stays visible', async () => {
    let stage = 'home'
    const longPressCalls: Array<{ x: number; y: number; duration: number }> = []

    const postingScreen = [
      { ref: '@e59', type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
    ]
    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
      ],
      posting: postingScreen,
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? postingScreen) }] }
      }
      if (toolName === 'mobile_long_press_on_screen_at_coordinates') {
        longPressCalls.push({
          x: Number(args.x ?? 0),
          y: Number(args.y ?? 0),
          duration: Number(args.duration ?? 0),
        })
        return { content: [{ type: 'text', text: 'ok' }] }
      }
      if (toolName === 'mobile_get_device_logs') {
        return {
          content: [
            {
              type: 'text',
              text: '12-16 21:56:12.100 I NotificationManager: enqueueToast pkg=com.shopee.id text=Verifikasi akun terlebih dahulu',
            },
          ],
        }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        if (stage === 'home') stage = 'live_feed'
        else if (stage === 'live_feed') stage = 'camera'
        else if (stage === 'camera') stage = 'gallery'
        else if (stage === 'gallery') stage = 'posting'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const driver = createDefaultMobileMcpUploadDriver(withOwnProfile(invoker), {
        stepDelayMs: 1,
        stepJitterMs: 0,
        random: () => 0.5,
        getCalibration: () => ({
          version: 9,
          platforms: {
            shopee: {
              behavior: {
                publishTapMode: 'short_press',
                publishTapDurationMs: 95,
                postPublishWaitMs: 1200,
                postPublishRecheckWaitMs: 600,
              },
            },
          },
        }),
      })
      let finished = false
      const promise = driver(
        makeJob('shopee', { caption: '', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        finished = true
      })
      for (let i = 0; i < 40 && !finished; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const res = await promise
      expect(longPressCalls).toEqual([{ x: 610, y: 2122, duration: 95 }])
      expect(res.outcome).toBe('uncertain')
      if (res.outcome === 'uncertain') {
        expect(res.failureMessage).toContain('short_press:95ms')
        expect(res.failureMessage).toContain('diag:log:')
        expect(res.failureMessage).toContain('Verifikasi akun terlebih dahulu')
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('honors live calibration behavior publishTapMode ref on final Publish tap', async () => {
    let stage = 'home'
    const refTaps: string[] = []

    const screenMap: Record<string, unknown[]> = {
      home: [
        { type: 'Button', label: 'Create', identifier: 'com.ss.android.ugc.trill:id/osa', coordinates: { x: 432, y: 2085, width: 216, height: 129 } },
      ],
      picker: [
        { type: 'ImageView', identifier: 'com.ss.android.ugc.trill:id/p29', coordinates: { x: 364, y: 332, width: 353, height: 353 } },
      ],
      post: [
        { ref: '@e77', type: 'Button', text: 'Post', identifier: 'com.ss.android.ugc.trill:id/tr0', coordinates: { x: 550, y: 2056, width: 498, height: 126 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.tiktok.com/@sliceoflivou/video/7500000000999', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(screenMap[stage] ?? []) }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        if (typeof args.ref === 'string') refTaps.push(args.ref)
        if (stage === 'home') stage = 'picker'
        else if (stage === 'picker') stage = 'post'
        else if (stage === 'post') stage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const driver = createDefaultMobileMcpUploadDriver(invoker, {
      stepDelayMs: 0,
      stepJitterMs: 0,
      getCalibration: () => ({
        version: 10,
        platforms: {
          tiktok: {
            behavior: {
              publishTapMode: 'ref',
            },
          },
        },
      }),
    })
    const res = await driver(makeJob('tiktok', { caption: '', productNames: [] }), makeStaged())
    expect(refTaps).toEqual(['@e77'])
    expect(res).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000999',
      }),
    )
  })

  it('uses screen-height-relative keyboard-lift bounds so 720p bottom-bar Publish and Facebook top-header Publish never press extra BACK', async () => {
    // 1. 720p Shopee phone: bottom-bar btn_post sits at y=1168 (<1700 legacy threshold, >=72% of 1280).
    let shopeeStage = 'home'
    let shopeeBackCount = 0
    const shopeeTapCoords: Array<{ x: number; y: number }> = []
    const shopeeScreens: Record<string, unknown[]> = {
      home: [
        { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 330, y: 1180, width: 60, height: 60 } },
      ],
      live_feed: [
        { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 640, y: 60, width: 56, height: 56 } },
      ],
      camera: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 540, y: 1000, width: 100, height: 140 } },
      ],
      gallery: [
        { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 240, y: 120, width: 160, height: 60 } },
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 100, y: 240, width: 80, height: 80 } },
      ],
      posting: [
        { type: 'RelativeLayout', identifier: 'com.shopee.id.dfpluginshopee16:id/ll_title_layout', coordinates: { x: 0, y: 48, width: 720, height: 80 } },
        { type: 'EditText', text: '', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 180, y: 160, width: 500, height: 180 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 80, y: 1120, width: 560, height: 96 } },
      ],
      posting_captioned: [
        { type: 'RelativeLayout', identifier: 'com.shopee.id.dfpluginshopee16:id/ll_title_layout', coordinates: { x: 0, y: 48, width: 720, height: 80 } },
        { type: 'EditText', text: 'Caption 720p', identifier: 'com.shopee.id.dfpluginshopee16:id/et_caption', coordinates: { x: 180, y: 160, width: 500, height: 180 } },
        { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 80, y: 1120, width: 560, height: 96 } },
      ],
      live_feed_after_post: [
        { type: 'LinearLayout', identifier: 'com.shopee.id:id/sp_bottom_tab_layout', coordinates: { x: 0, y: 1180, width: 720, height: 100 } },
      ],
    }

    const shopeeInvoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_get_screen_size') {
        return { content: [{ type: 'text', text: '720x1280' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(shopeeScreens[shopeeStage] ?? []) }] }
      }
      if (toolName === 'mobile_press_button' && args.button === 'BACK') {
        shopeeBackCount += 1
      }
      if (toolName === 'mobile_type_keys') {
        shopeeStage = 'posting_captioned'
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        shopeeTapCoords.push({ x, y })
        if (shopeeStage === 'home') shopeeStage = 'live_feed'
        else if (shopeeStage === 'live_feed') shopeeStage = 'camera'
        else if (shopeeStage === 'camera') shopeeStage = 'gallery'
        else if (shopeeStage === 'gallery') shopeeStage = 'posting'
        else if (shopeeStage === 'posting_captioned' && y > 1000) shopeeStage = 'live_feed_after_post'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    // 2. Facebook composer with captionBlurBeforePublish enabled and top-header Post at y=120.
    let fbStage = 'home'
    let fbBackCount = 0
    const fbScreens: Record<string, unknown[]> = {
      home: [
        { type: 'Button', text: "What's on your mind?", coordinates: { x: 120, y: 300, width: 840, height: 100 } },
      ],
      composer_empty: [
        { type: 'Button', text: 'Photo/video', coordinates: { x: 40, y: 1800, width: 400, height: 80 } },
      ],
      gallery: [
        { type: 'ImageView', label: 'media_item', coordinates: { x: 40, y: 400, width: 200, height: 200 } },
      ],
      composer: [
        { type: 'EditText', text: "What's on your mind?", coordinates: { x: 40, y: 320, width: 1000, height: 300 } },
        { type: 'Button', text: 'Post', coordinates: { x: 880, y: 80, width: 160, height: 80 } },
      ],
      composer_captioned: [
        { type: 'EditText', text: 'FB caption', coordinates: { x: 40, y: 320, width: 1000, height: 300 } },
        { type: 'Button', text: 'Post', coordinates: { x: 880, y: 80, width: 160, height: 80 } },
      ],
      published: [
        { type: 'TextView', text: 'Posted https://www.facebook.com/sliceoflivou/posts/123', coordinates: { x: 100, y: 400, width: 600, height: 60 } },
      ],
    }

    const fbInvoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.facebook.katana']) }] }
      }
      if (toolName === 'mobile_get_screen_size') {
        return { content: [{ type: 'text', text: '1080x2340' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: JSON.stringify(fbScreens[fbStage] ?? []) }] }
      }
      if (toolName === 'mobile_press_button' && args.button === 'BACK') {
        fbBackCount += 1
      }
      if (toolName === 'mobile_type_keys') {
        fbStage = 'composer_captioned'
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        const x = Number(args.x ?? 0)
        const y = Number(args.y ?? 0)
        if (fbStage === 'home') fbStage = 'composer_empty'
        else if (fbStage === 'composer_empty') fbStage = 'gallery'
        else if (fbStage === 'gallery') fbStage = 'composer'
        else if (fbStage === 'composer_captioned' && x > 800 && y < 200) fbStage = 'published'
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    vi.useFakeTimers()
    try {
      const shopeeDriver = createDefaultMobileMcpUploadDriver(withOwnProfile(shopeeInvoker), {
        stepDelayMs: 1,
        stepJitterMs: 0,
        random: () => 0.5,
      })
      let shopeeDone = false
      const shopeePromise = shopeeDriver(
        makeJob('shopee', { caption: 'Caption 720p', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        shopeeDone = true
      })
      for (let i = 0; i < 40 && !shopeeDone; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const shopeeRes = await shopeePromise
      expect(shopeeTapCoords).toContainEqual({ x: 360, y: 88 })
      expect(shopeeBackCount).toBe(1)
      expect(shopeeRes).toEqual(expect.objectContaining({ outcome: 'published' }))

      const fbDriver = createDefaultMobileMcpUploadDriver(fbInvoker, {
        stepDelayMs: 1,
        stepJitterMs: 0,
        random: () => 0.5,
        getCalibration: () => ({
          version: 11,
          platforms: {
            facebook: { behavior: { captionBlurBeforePublish: true } },
          },
        }),
      })
      let fbDone = false
      const fbPromise = fbDriver(
        makeJob('facebook', { caption: 'FB caption', productNames: [] }),
        makeStaged(),
      ).finally(() => {
        fbDone = true
      })
      for (let i = 0; i < 40 && !fbDone; i += 1) {
        await vi.advanceTimersByTimeAsync(3500)
      }
      const fbRes = await fbPromise
      expect(fbBackCount).toBe(1)
      expect(fbRes).toEqual(
        expect.objectContaining({
          outcome: 'published',
          publishedUrl: 'https://www.facebook.com/sliceoflivou/posts/123',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('downgrades post-publish error dialog or crash-to-launcher to uncertain instead of claiming false published', async () => {
    const runPostPublishScenario = async (afterPostScreen: unknown[]) => {
      let stage = 'home'
      const screens: Record<string, unknown[]> = {
        home: [
          { type: 'TextView', text: 'Live & Video', label: 'tab_bar_button_video_and_live', identifier: 'com.shopee.id:id/icon', coordinates: { x: 507, y: 2101, width: 66, height: 66 } },
        ],
        live_feed: [
          { type: 'ViewGroup', label: 'click top right create icon', coordinates: { x: 980, y: 108, width: 63, height: 63 } },
        ],
        camera: [
          { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_gallery_entrance', coordinates: { x: 793, y: 1736, width: 137, height: 216 } },
        ],
        gallery: [
          { type: 'TextView', text: 'Video', selected: true, coordinates: { x: 455, y: 200, width: 171, height: 80 } },
          { type: 'LinearLayout', identifier: 'com.shopee.id:id/ll_check', coordinates: { x: 172, y: 352, width: 95, height: 95 } },
        ],
        posting: [
          { type: 'TextView', text: 'Posting', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 182, y: 2059, width: 856, height: 126 } },
        ],
        after_post: afterPostScreen,
      }
      const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
        if (toolName === 'mobile_list_apps') {
          return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
        }
        if (toolName === 'mobile_list_elements_on_screen') {
          return { content: [{ type: 'text', text: JSON.stringify(screens[stage] ?? []) }] }
        }
        if (toolName === 'mobile_click_on_screen_at_coordinates') {
          const y = Number(args.y ?? 0)
          if (stage === 'home') stage = 'live_feed'
          else if (stage === 'live_feed') stage = 'camera'
          else if (stage === 'camera') stage = 'gallery'
          else if (stage === 'gallery') stage = 'posting'
          else if (stage === 'posting' && y > 2000) stage = 'after_post'
        }
        return { content: [{ type: 'text', text: 'ok' }] }
      }
      const driver = createDefaultMobileMcpUploadDriver(invoker, { stepDelayMs: 0, stepJitterMs: 0 })
      return driver(makeJob('shopee', { caption: '', productNames: [] }), makeStaged())
    }

    const dialogRes = await runPostPublishScenario([
      { type: 'TextView', text: 'Terjadi kesalahan jaringan', identifier: 'android:id/alertTitle', coordinates: { x: 100, y: 900, width: 880, height: 80 } },
      { type: 'Button', text: 'OK', identifier: 'android:id/button1', coordinates: { x: 400, y: 1200, width: 280, height: 80 } },
    ])
    expect(dialogRes).toEqual(
      expect.objectContaining({
        outcome: 'uncertain',
        failureCode: 'publish_outcome_uncertain',
      }),
    )
    if (dialogRes.outcome === 'uncertain') {
      expect(dialogRes.failureMessage).toContain('post_publish_guard:error_dialog')
    }

    const launcherRes = await runPostPublishScenario([
      { type: 'ViewGroup', text: 'Home screen', identifier: 'com.sec.android.app.launcher:id/workspace', coordinates: { x: 0, y: 0, width: 1080, height: 2200 } },
    ])
    expect(launcherRes).toEqual(
      expect.objectContaining({
        outcome: 'uncertain',
        failureCode: 'publish_outcome_uncertain',
      }),
    )
    if (launcherRes.outcome === 'uncertain') {
      expect(launcherRes.failureMessage).toContain('post_publish_guard:returned_to_launcher')
    }
  })

  it('captures isolated failure screenshots via adb exec-out screencap and retries transient completeJob 5xx without downgrading published or ignoring renew 409', async () => {
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    )
    const adbCalls: Array<{ file: string; args: readonly string[] }> = []
    const fakeExecFile = ((
      file: string,
      args: readonly string[] | null | undefined,
      _options: unknown,
      callback?: (error: Error | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      adbCalls.push({ file, args: args ?? [] })
      callback?.(null, pngBytes, Buffer.alloc(0))
      return undefined as never
    }) as unknown as typeof execFile

    const shot = await captureAdbFailureScreenshot('/usr/bin/adb', 'R58M364DQSA', {
      execImpl: fakeExecFile,
    })
    expect(adbCalls).toEqual([
      { file: '/usr/bin/adb', args: ['-s', 'R58M364DQSA', 'exec-out', 'screencap', '-p'] },
    ])
    expect(shot).toEqual({
      base64: pngBytes.toString('base64'),
      mimeType: 'image/png',
    })

    // Transient HTTP 502 on completeJob retries with the confirmed `published` payload (never downgraded to `uncertain`).
    const completeCalls: Array<Parameters<MobileUploadJobsClient['completeJob']>[0]> = []
    let completeAttempt = 0
    const retryJobsClient: MobileUploadJobsClient = {
      pollDueJobs: vi.fn(async () => [makeJob('instagram')]),
      checkpointJob: vi.fn(async () => ({ ok: true as const, leaseExpiresAt: '2099-12-13T07:10:00.000Z' })),
      completeJob: vi.fn(async (input) => {
        completeCalls.push(input)
        completeAttempt += 1
        if (completeAttempt < 3) {
          throw new Error('Mobile upload job request rejected (HTTP 502)')
        }
        return { ok: true as const, status: 'completed' as const }
      }),
    }
    const retryScheduler = createMultiDeviceUploadScheduler({
      jobsClient: retryJobsClient,
      mediaStager: {
        stageJobMediaToDevice: async () => makeStaged(),
        cleanupJobMedia: async () => {},
      },
      listDevices: async () => [{ id: 'R58M364DQSA', name: 'Galaxy A30', state: 'online' }],
      renewIntervalMs: 0,
      completeRetryDelaysMs: [0, 0],
      uploadDriver: async () => ({
        outcome: 'published',
        publishedUrl: 'https://www.instagram.com/reel/retry-ok/',
        publishedAt: '2026-12-13T07:01:00.000Z',
        commentOutcome: {
          status: 'posted',
          commentUrl: 'https://www.instagram.com/reel/retry-ok/',
        },
      }),
    })
    await retryScheduler.runTick()
    await retryScheduler.waitForIdle()
    expect(completeCalls).toHaveLength(3)
    for (const call of completeCalls) {
      expect(call.outcome).toBe('published')
      expect(call.publishedUrl).toBe('https://www.instagram.com/reel/retry-ok/')
      expect(call.commentOutcome).toEqual({
        status: 'posted',
        commentUrl: 'https://www.instagram.com/reel/retry-ok/',
      })
    }

    // HTTP 409 on renew aborts pre-publish work cleanly and never launches uploadDriver.
    let stageSignalAborted = false
    const renewDriverSpy = vi.fn(async () => ({
      outcome: 'published' as const,
      publishedUrl: 'https://shopee.co.id/sliceoflivou',
    }))
    const renewCompleteSpy = vi.fn(async () => ({ ok: true as const, status: 'failed' as const }))
    const renewJobsClient: MobileUploadJobsClient = {
      pollDueJobs: vi.fn(async () => [makeJob('shopee')]),
      checkpointJob: vi.fn(async (input) => {
        if (input.phase === 'renew') {
          throw new Error('Mobile upload job request rejected (HTTP 409)')
        }
        return { ok: true as const, leaseExpiresAt: '2099-12-13T07:10:00.000Z' }
      }),
      completeJob: renewCompleteSpy,
    }
    const renewScheduler = createMultiDeviceUploadScheduler({
      jobsClient: renewJobsClient,
      mediaStager: {
        stageJobMediaToDevice: ({ signal }) =>
          new Promise((_resolve, reject) => {
            if (signal?.aborted) {
              stageSignalAborted = true
              reject(new Error('aborted'))
              return
            }
            signal?.addEventListener(
              'abort',
              () => {
                stageSignalAborted = true
                reject(new Error('aborted'))
              },
              { once: true },
            )
          }),
        cleanupJobMedia: async () => {},
      },
      listDevices: async () => [{ id: 'R58M364DQSA', name: 'Galaxy A30', state: 'online' }],
      renewIntervalMs: 10,
      completeRetryDelaysMs: [0, 0],
      uploadDriver: renewDriverSpy,
    })
    await renewScheduler.runTick()
    await renewScheduler.waitForIdle()
    expect(stageSignalAborted).toBe(true)
    expect(renewDriverSpy).not.toHaveBeenCalled()
    expect(renewCompleteSpy).not.toHaveBeenCalled()
  })

  it('forwards cartAttached: true from uploadDriver through MultiDeviceUploadScheduler into completeJob for TikTok ready accounts', async () => {
    const completedPayloads: Array<Parameters<MobileUploadJobsClient['completeJob']>[0]> = []
    const jobsClient: MobileUploadJobsClient = {
      pollDueJobs: vi.fn(async () => [makeJob('tiktok', { productNames: ['Odette Oversized Shirt'] })]),
      checkpointJob: vi.fn(async () => ({ ok: true as const, leaseExpiresAt: '2099-12-13T07:10:00.000Z' })),
      completeJob: vi.fn(async (input) => {
        completedPayloads.push(input)
        return { ok: true as const, status: 'completed' as const }
      }),
    }
    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager: {
        stageJobMediaToDevice: async () => makeStaged(),
        cleanupJobMedia: async () => {},
      },
      listDevices: async () => [{ id: 'R58M364DQSA', name: 'Galaxy A30', state: 'online' }],
      renewIntervalMs: 0,
      uploadDriver: async () => ({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000123',
        publishedAt: '2026-12-13T07:01:00.000Z',
        cartAttached: true,
      }),
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()
    expect(completedPayloads).toHaveLength(1)
    expect(completedPayloads[0]).toEqual(
      expect.objectContaining({
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@sliceoflivou/video/7500000000123',
        cartAttached: true,
      }),
    )
  })
})
