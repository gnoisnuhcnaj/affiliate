// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  AutoSchedulePlatformRows,
  type PublicationRowView,
} from '@/components/auto-schedule-publication'
import { TikTokCartScheduleSheet } from '@/components/tiktok-cart-schedule-sheet'
import { WorkspaceList } from '@/components/workspace-list'
import { buildWorkspaceRows } from '@/lib/workspace-rows'
import type { PendingTikTokCartItem } from '@/lib/tiktok-cart-scheduling-shared'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))
vi.mock('@/components/content-grid', () => ({
  ContentCardMedia: ({ photo }: { photo: { contentCode: string | null } }) => (
    <div data-testid="card-media">{photo.contentCode}</div>
  ),
}))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => null }))
vi.mock('@/components/use-business-now', () => ({ useBusinessNow: () => null }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const sampleItems: PendingTikTokCartItem[] = [
  {
    unggahanId: 'u-mature-1',
    contentId: 'c-1',
    contentCode: '501-R',
    linkUpload: 'https://www.tiktok.com/@slotone/video/501',
    uploadedAt: '2099-11-30T02:00:00.000Z',
    daysSinceUpload: 5,
    views: 2400,
    organicMaturity: 'mature',
    organicMaturityReason: 'age_and_views',
    daysUntilMature: 0,
    accountId: 'acc-1',
    accountUsername: 'slotone',
    tiktokCartStatus: 'ready',
    deviceSlot: {
      deviceId: 'dev-a',
      deviceName: 'HP Kantor A',
      deviceState: 'device',
      deviceLastSeenAt: '2099-12-05T02:00:00.000Z',
      bridgeId: 'b-1',
      bridgeName: 'PC Kantor',
      slotNumber: 1,
    },
    products: [{ id: 'p-1', name: 'Serum Glow', inCart: false }],
    activeJob: null,
    eligibility: 'ready_to_schedule',
  },
  {
    unggahanId: 'u-warming-1',
    contentId: 'c-2',
    contentCode: '502-R',
    linkUpload: 'https://www.tiktok.com/@slotone/video/502',
    uploadedAt: '2099-12-04T02:00:00.000Z',
    daysSinceUpload: 1,
    views: 150,
    organicMaturity: 'warming',
    organicMaturityReason: 'warming',
    daysUntilMature: 2,
    accountId: 'acc-1',
    accountUsername: 'slotone',
    tiktokCartStatus: 'ready',
    deviceSlot: {
      deviceId: 'dev-a',
      deviceName: 'HP Kantor A',
      deviceState: 'device',
      deviceLastSeenAt: '2099-12-05T02:00:00.000Z',
      bridgeId: 'b-1',
      bridgeName: 'PC Kantor',
      slotNumber: 1,
    },
    products: [{ id: 'p-1', name: 'Serum Glow', inCart: false }],
    activeJob: null,
    eligibility: 'ready_to_schedule',
  },
]

describe('TikTokCartScheduleSheet — Organic Maturity Filter & Batch Schedule UI', () => {
  it('displays maturity badges + views, filters warming vs mature, and posts batch_schedule for mature items', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            scheduled: [
              {
                unggahanId: 'u-mature-1',
                jobId: 'job-1',
                scheduledAt: '2099-12-05T03:00:00.000Z',
                deviceName: 'HP Kantor A',
              },
            ],
            skipped: [],
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: sampleItems }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const onChanged = vi.fn()
    render(<TikTokCartScheduleSheet canEdit onChanged={onChanged} />)

    fireEvent.click(screen.getByRole('button', { name: /Keranjang TikTok/i }))

    await waitFor(() => {
      expect(screen.getByText('501-R')).toBeTruthy()
      expect(screen.getByText('502-R')).toBeTruthy()
    })

    expect(screen.getByText('Matang Organik')).toBeTruthy()
    expect(screen.getByText(/Dipanasin · 2h lagi/)).toBeTruthy()
    expect(screen.getByText(/2\.400 views|2,400 views/)).toBeTruthy()
    expect(
      screen.getByText(
        /Akun TikTok berstatus Upload Saja \(belum bisa keranjang\) otomatis dilewati dan tidak masuk antrean ini\./i,
      ),
    ).toBeTruthy()
    expect(screen.getByRole('tab', { name: /Belum Dicek \(0\)/i })).toBeTruthy()

    // Filter to Matang Organik only -> hides warming 502-R
    fireEvent.click(screen.getByRole('button', { name: /^Matang Organik \(1\)$/i }))
    expect(screen.getByText('501-R')).toBeTruthy()
    expect(screen.queryByText('502-R')).toBeNull()

    // Select all mature items with 1 click -> Batch Schedule button becomes enabled for (1)
    fireEvent.click(screen.getByRole('button', { name: /^Pilih Matang Organik \(1\)$/i }))
    const batchButton = screen.getByRole('button', { name: /Jadwalkan Batch \(1\)/i })
    expect((batchButton as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(batchButton)

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find((call) => call[1]?.method === 'POST')
      expect(postCall).toBeTruthy()
      expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
        action: 'batch_schedule',
        unggahanIds: ['u-mature-1'],
      })
    })
    expect(onChanged).toHaveBeenCalled()
  })

  it('shows destructive Alert with Coba lagi instead of false empty state on fetch error, then recovers on retry', async () => {
    let shouldFail = true
    const fetchMock = vi.fn(async () => {
      if (shouldFail) {
        return new Response(JSON.stringify({ error: 'Server keranjang sedang sibuk' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: sampleItems }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<TikTokCartScheduleSheet canEdit />)
    fireEvent.click(screen.getByRole('button', { name: /Keranjang TikTok/i }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Server keranjang sedang sibuk')
    expect(screen.queryByText(/Belum ada unggahan TikTok/i)).toBeNull()

    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: /Coba lagi/i }))

    await waitFor(() => {
      expect(screen.getByText('501-R')).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })
})

describe('AutoSchedulePlatformRows — Comment Auto enablement for Mobile MCP vs Cloud', () => {
  const makeFacebookRow = (supportedStages: 'main' | 'main_and_comment', reasonCode: string): PublicationRowView => ({
    id: 'row-fb-1',
    platform: 'facebook',
    accountId: 'acc-fb-1',
    accountUsername: 'slotone',
    overall: { label: 'Postingan berhasil · komentar menunggu', tone: 'partial' },
    auto: {
      ready: true,
      supportedStages,
      reasonCode,
      reason: supportedStages === 'main_and_comment' ? 'Siap otomatis via HP' : 'Komentar manual',
    },
    stages: [
      {
        id: 'st-main',
        queueId: 'row-fb-1',
        kind: 'main',
        status: 'completed',
        method: 'auto',
        resultUrl: 'https://www.facebook.com/reel/123456',
        resultAt: '2099-12-05T03:00:00.000Z',
        timePrecision: 'instant',
        externalId: 'mobile-mcp:dev-a:1',
        attemptToken: null,
        attemptNumber: 1,
        failureCode: null,
        failureMessage: null,
        cartConfirmed: null,
        providerId: 'mobile-mcp',
      },
      {
        id: 'st-comment',
        queueId: 'row-fb-1',
        kind: 'comment',
        status: 'pending',
        method: null,
        resultUrl: null,
        resultAt: null,
        timePrecision: null,
        externalId: null,
        attemptToken: null,
        attemptNumber: 0,
        failureCode: null,
        failureMessage: null,
        cartConfirmed: null,
      },
    ],
  })

  it('enables Comment Auto with Connected badge on Mobile MCP Facebook and forwards kind="comment"', async () => {
    const onAutoPost = vi.fn()
    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[makeFacebookRow('main_and_comment', 'ready')]}
          identityChosen
          platformAccounts={{ facebook: true }}
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={onAutoPost}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
        />
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: /facebook/i }))
    const postBtn = await screen.findByRole('button', { name: /^Post$/i })
    fireEvent.pointerDown(postBtn)
    fireEvent.click(postBtn)

    const autoItem = await screen.findByRole('menuitem', { name: /Auto/i })
    expect(autoItem.getAttribute('aria-disabled')).not.toBe('true')
    expect(autoItem.textContent).toContain('Connected')

    fireEvent.click(autoItem)
    expect(onAutoPost).toHaveBeenCalledWith('row-fb-1', 'comment')
  })

  it('keeps Comment Auto disabled with Not connected badge on cloud comment_unsupported rows', async () => {
    const onAutoPost = vi.fn()
    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[makeFacebookRow('main', 'comment_unsupported')]}
          identityChosen
          platformAccounts={{ facebook: true }}
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={onAutoPost}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
        />
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: /facebook/i }))
    const postBtn = await screen.findByRole('button', { name: /^Post$/i })
    fireEvent.pointerDown(postBtn)
    fireEvent.click(postBtn)

    const autoItem = await screen.findByRole('menuitem', { name: /Auto/i })
    expect(autoItem.getAttribute('aria-disabled')).toBe('true')
    expect(autoItem.textContent).toContain('Not connected')
  })

  it('hides PostMenu on actively scheduled Mobile MCP stage while keeping Ubah Jadwal and Batalkan', async () => {
    const scheduledRow: PublicationRowView = {
      id: 'row-ig-1',
      platform: 'instagram',
      accountId: 'acc-ig-1',
      accountUsername: 'slotone',
      overall: { label: 'Terjadwal', tone: 'working' },
      auto: {
        ready: true,
        supportedStages: 'main',
        reasonCode: 'ready',
        reason: 'Siap otomatis via HP',
      },
      stages: [
        {
          id: 'st-ig-main',
          queueId: 'row-ig-1',
          kind: 'main',
          status: 'progress',
          method: 'auto',
          scheduledAt: '2099-12-05T03:00:00.000Z',
          resultUrl: null,
          resultAt: null,
          timePrecision: null,
          externalId: null,
          attemptToken: null,
          attemptNumber: 0,
          failureCode: null,
          failureMessage: null,
          cartConfirmed: null,
          providerId: 'mobile-mcp',
        },
      ],
    }

    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[scheduledRow]}
          identityChosen
          platformAccounts={{ instagram: true }}
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={vi.fn()}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
          onCancelSchedule={vi.fn()}
        />
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: /instagram/i }))
    expect(await screen.findByRole('button', { name: /Ubah Jadwal/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Batalkan/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Post$/i })).toBeNull()
  })

  it('hides PostMenu on Mobile MCP unknown (Perlu cek HP) stage while keeping Detail error', async () => {
    const unknownRow: PublicationRowView = {
      id: 'row-ig-2',
      platform: 'instagram',
      accountId: 'acc-ig-1',
      accountUsername: 'slotone',
      overall: { label: 'Perlu cek HP', tone: 'unknown' },
      auto: {
        ready: true,
        supportedStages: 'main',
        reasonCode: 'ready',
        reason: 'Siap otomatis via HP',
      },
      stages: [
        {
          id: 'st-ig-unknown',
          queueId: 'row-ig-2',
          kind: 'main',
          status: 'unknown',
          method: 'auto',
          scheduledAt: null,
          resultUrl: null,
          resultAt: null,
          timePrecision: null,
          externalId: null,
          attemptToken: null,
          attemptNumber: 1,
          failureCode: 'post_publish_uncertain',
          failureMessage: 'Status unggahan belum pasti, cek HP dulu.',
          cartConfirmed: null,
          providerId: 'mobile-mcp',
        },
      ],
    }

    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[unknownRow]}
          identityChosen
          platformAccounts={{ instagram: true }}
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={vi.fn()}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
          onOpenFailureDetail={vi.fn()}
        />
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: /instagram/i }))
    expect(await screen.findByRole('button', { name: /Detail error/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Post$/i })).toBeNull()
  })

  it('shows Auto dari IG and hides primary Post button on Facebook & Threads when Instagram cross-post is enabled', async () => {
    const onManual = vi.fn()
    const idleFacebookRow: PublicationRowView = {
      id: 'row-fb-idle',
      platform: 'facebook',
      accountId: 'acc-fb-1',
      accountUsername: 'slotone',
      overall: { label: 'Menunggu', tone: 'idle' },
      auto: {
        ready: true,
        supportedStages: 'main_and_comment',
        reasonCode: 'ready',
        reason: 'Siap otomatis via HP',
      },
      stages: [
        {
          id: 'st-fb-main',
          queueId: 'row-fb-idle',
          kind: 'main',
          status: 'pending',
          method: null,
          resultUrl: null,
          resultAt: null,
          timePrecision: null,
          externalId: null,
          attemptToken: null,
          attemptNumber: 0,
          failureCode: null,
          failureMessage: null,
          cartConfirmed: null,
        },
        {
          id: 'st-fb-comment',
          queueId: 'row-fb-idle',
          kind: 'comment',
          status: 'pending',
          method: null,
          resultUrl: null,
          resultAt: null,
          timePrecision: null,
          externalId: null,
          attemptToken: null,
          attemptNumber: 0,
          failureCode: null,
          failureMessage: null,
          cartConfirmed: null,
        },
      ],
    }

    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[idleFacebookRow]}
          contentId="c-cross"
          identityChosen
          platformAccounts={{ tiktok: true, instagram: true, facebook: true, threads: true, shopee: true }}
          crossPostSetting={{ instagramToFacebook: true, instagramToThreads: true }}
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={vi.fn()}
          onManual={onManual}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
        />
      </TooltipProvider>,
    )

    // Helper line near Platform / Jadwalkan Semua Platform
    expect(
      screen.getByText(/Auto-post cukup sampai Instagram — Facebook & Threads tayang otomatis lewat cross-post IG\./i),
    ).toBeTruthy()

    // Both Facebook (queue row) & Threads (NoQueueRow) show Auto dari IG instead of Waiting + Cross-post dari IG
    const fbTrigger = screen.getByRole('button', { name: /facebook/i })
    expect(fbTrigger.textContent).toContain('Auto dari IG')
    expect(fbTrigger.textContent).not.toContain('Waiting')
    expect(fbTrigger.textContent).not.toContain('Cross-post dari IG')

    const threadsTrigger = screen.getByRole('button', { name: /threads/i })
    expect(threadsTrigger.textContent).toContain('Auto dari IG')
    expect(threadsTrigger.textContent).not.toContain('Waiting')
    expect(threadsTrigger.textContent).not.toContain('Cross-post dari IG')

    // Expand Facebook row -> clean notice, no primary Post button, subtle Lapor manual button works
    fireEvent.click(fbTrigger)
    expect(
      await screen.findByText(
        /Otomatis tayang lewat cross-post dari Instagram — jadwal cukup sampai Instagram\./i,
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Post$/i })).toBeNull()
    const fbManualBtn = screen.getByRole('button', { name: /Lapor manual/i })
    fireEvent.click(fbManualBtn)
    expect(onManual).toHaveBeenCalledWith('row-fb-idle', 'main')

    // Expand Threads NoQueueRow -> clean notice, no primary Post button, subtle Lapor manual works
    fireEvent.click(threadsTrigger)
    expect(
      await screen.findByText(
        /Otomatis tayang lewat cross-post dari Instagram — jadwal cukup sampai Instagram\./i,
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Post$/i })).toBeNull()
    const threadsManualBtn = screen.getByRole('button', { name: /Lapor manual/i })
    fireEvent.click(threadsManualBtn)
    expect(onManual).toHaveBeenCalledWith('no-row:c-cross:threads', 'main')
  })

  it('shows Upload saja badge and suppresses cart prompts on TikTok row when tiktokCartStatus is not_ready', async () => {
    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[]}
          sourceUpload={{
            id: 'u-tt-1',
            linkUpload: 'https://www.tiktok.com/@slotone/video/7401',
            uploadedAt: '2099-12-05',
            accountUsername: 'slotone',
            accountArchived: false,
            cartConfirmed: false,
            cartProductIds: [],
            productCount: 1,
            products: [{ id: 'p-1', name: 'Serum Glow', inCart: false }],
          }}
          identityChosen
          platformAccounts={{ tiktok: true }}
          tiktokCartStatus="not_ready"
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={vi.fn()}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
        />
      </TooltipProvider>,
    )

    const ttTrigger = screen.getByRole('button', { name: /tiktok/i })
    expect(ttTrigger.textContent).toContain('Upload saja')
    expect(ttTrigger.textContent).not.toContain('Belum Ada Keranjang')

    fireEvent.click(ttTrigger)
    expect(
      await screen.findByText(/Belum bisa keranjang — hanya upload organik, tidak masuk jadwal keranjang/i),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Keranjang$/i })).toBeNull()
  })

  it('shows Bisa keranjang badge on TikTok row when tiktokCartStatus is ready', () => {
    render(
      <TooltipProvider>
        <AutoSchedulePlatformRows
          rows={[]}
          identityChosen
          platformAccounts={{ tiktok: true }}
          tiktokCartStatus="ready"
          busy={false}
          canEdit
          captionReady
          commentReady
          materialReady
          onAutoPost={vi.fn()}
          onManual={vi.fn()}
          onManualSource={vi.fn()}
          onEditCart={vi.fn()}
        />
      </TooltipProvider>,
    )

    const ttTrigger = screen.getByRole('button', { name: /tiktok/i })
    expect(ttTrigger.textContent).toContain('Bisa keranjang')
  })

  it('renders Auto dari IG in WorkspaceList left-rail chips when Instagram cross-post is enabled', () => {
    const workspaceRows = buildWorkspaceRows(
      [
        {
          id: 'c-rail-1',
          contentCode: '509-R',
          filename: 'cover.jpg',
          videoFilename: null,
          accountUsername: 'slotone',
          publishedUploads: [],
        },
      ],
      [],
      { 'c-rail-1': { tiktok: true, shopee: true, instagram: true, threads: true, facebook: true } },
      {},
      {
        crossPostPrefs: {
          slotone: { instagramToFacebook: true, instagramToThreads: true },
        },
      },
    )

    render(<WorkspaceList rows={workspaceRows} selectedId="c-rail-1" onSelect={vi.fn()} />)

    expect(screen.getByTitle('facebook · Auto dari IG')).toBeTruthy()
    expect(screen.getByTitle('threads · Auto dari IG')).toBeTruthy()
    expect(screen.getByTitle('instagram · Menunggu')).toBeTruthy()
  })
})
