// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  AutoSchedulePlatformRows,
  type PublicationRowView,
} from '@/components/auto-schedule-publication'
import { TikTokCartScheduleSheet } from '@/components/tiktok-cart-schedule-sheet'
import type { PendingTikTokCartItem } from '@/lib/tiktok-cart-scheduling-shared'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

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
})
