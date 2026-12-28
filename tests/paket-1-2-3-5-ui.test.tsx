// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NewContentSheet } from '@/components/content-upload-sheet'
import { MobileScheduleTimelinePanel } from '@/components/mobile-schedule-timeline-sheet'
import { MobileWeeklyPlannerPanel } from '@/components/mobile-weekly-planner-dialog'
import { TikTokCartScheduleSheet } from '@/components/tiktok-cart-schedule-sheet'
import type { MobileWeeklyPlannerResponse } from '@/lib/mobile-weekly-planner-shared'
import type { PendingTikTokCartItem } from '@/lib/tiktok-cart-scheduling-shared'

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: toastMocks,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))

vi.mock('@/components/drive-preview', () => ({
  DrivePreview: () => <div data-testid="mock-drive-preview" />,
}))

vi.mock('@/components/staged-media-preview', () => ({
  StagedMediaPreview: () => <div data-testid="mock-staged-media-preview" />,
}))

vi.mock('@/components/content-tag-picker', () => ({
  ContentTagPicker: () => <div data-testid="mock-tag-picker" />,
}))

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open?: boolean; children: React.ReactNode }) => (
    <div data-testid="mock-dialog" data-open={String(Boolean(open))}>
      {open ? children : null}
    </div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value?: string
    onValueChange?: (next: string) => void
    children: React.ReactNode
  }) => (
    <div data-testid="mock-select" data-value={value ?? ''}>
      <select
        aria-label="mock-select-input"
        value={value ?? ''}
        onChange={(event) => onValueChange?.(event.target.value)}
      >
        <option value="">--</option>
        {children}
      </select>
    </div>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}))

const originalFetch = global.fetch

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
  global.fetch = originalFetch
})

describe('Nomor 2 UI — Tombol Sinkronkan Views HP pada TikTokCartScheduleSheet', () => {
  it('sends action=queue_metrics_sync when operator clicks Sinkronkan Views HP', async () => {
    const sampleItem: PendingTikTokCartItem = {
      unggahanId: 'u-warm-1',
      contentId: 'c-1',
      contentCode: '001-R',
      linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/7400001',
      uploadedAt: '2026-12-04T03:00:00.000Z',
      daysSinceUpload: 1,
      views: 320,
      organicMaturity: 'warming',
      organicMaturityReason: 'warming',
      daysUntilMature: 2,
      accountId: 'acc-1',
      accountUsername: 'sliceoflivou',
      tiktokCartStatus: 'ready',
      deviceSlot: {
        deviceId: 'dev-1',
        deviceName: 'S22 milik Abang',
        deviceState: 'device',
        deviceLastSeenAt: '2026-12-05T10:00:00.000Z',
        bridgeId: 'b-1',
        bridgeName: 'PC Kantor Galaxy',
        slotNumber: 1,
      },
      products: [{ id: 'p-1', name: 'Serum Glow C', inCart: false }],
      activeJob: null,
      eligibility: 'ready_to_schedule',
    }

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { action?: string }
        if (body.action === 'queue_metrics_sync') {
          return new Response(JSON.stringify({ ok: true, queuedCount: 1 }), { status: 200 })
        }
      }
      return new Response(JSON.stringify({ items: [sampleItem] }), { status: 200 })
    })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<TikTokCartScheduleSheet canEdit />)
    fireEvent.click(screen.getByRole('button', { name: /Keranjang TikTok/i }))

    const syncBtn = await screen.findByRole('button', { name: /Sinkronkan Views HP/i })
    fireEvent.click(syncBtn)

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
      expect(postCall).toBeTruthy()
      const payload = JSON.parse(String(postCall?.[1]?.body ?? '{}')) as { action?: string }
      expect(payload.action).toBe('queue_metrics_sync')
    })

    await waitFor(() => {
      expect(toastMocks.success).toHaveBeenCalledWith(
        expect.stringContaining('1 video TikTok masuk antrean cek views HP'),
      )
    })
  })
})

describe('Nomor 5 UI — Jalur Cepat Creator Space -> Siap Jadwal pada NewContentSheet', () => {
  it('saves the Content with its captions, then schedules the ready platforms at the nearest slot', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/api/auto-schedule/schedule-all')) {
        return new Response(JSON.stringify({ ok: true, blockStartAt: '2099-12-05T02:00:00.000Z', scheduled: [], skippedPlatforms: [] }), { status: 202 })
      }
      if (url.includes('/api/auto-schedule/account-calendar')) {
        return new Response(JSON.stringify({ deviceName: 'S22', nextSlot: '2099-12-05T02:00:00.000Z', entries: [] }), { status: 200 })
      }
      if (url.includes('/api/auth/identity')) {
        return new Response(JSON.stringify({ member: { id: 'pic-1', name: 'Admin Livou' } }), { status: 200 })
      }
      if (url.includes('/api/options?scope=content')) {
        return new Response(
          JSON.stringify({
            accounts: [
              { id: 'acc-1', username: '@sliceoflivou', platform: 'tiktok' },
              { id: 'acc-2', username: '@sliceoflivou', platform: 'facebook' },
              { id: 'acc-3', username: '@sliceoflivou', platform: 'shopee' },
            ],
            options: [{ id: 'prod-1', affiliateShopeeLink: 'https://s.shopee.co.id/aff' }],
            deviceSlots: {
              sliceoflivou: {
                deviceId: 'dev-1',
                deviceName: 'S22 milik Abang',
                deviceState: 'device',
                deviceLastSeenAt: '2026-12-05T10:00:00.000Z',
                bridgeId: 'b-1',
                bridgeName: 'PC Kantor Galaxy',
                slotNumber: 1,
              },
            },
            captionTemplate: 'Wajib coba {produk} sekarang! {link}',
          }),
          { status: 200 },
        )
      }
      if (url.includes('/import-media')) {
        return new Response(
          JSON.stringify({
            status: 'ready',
            attemptId: 'att-1',
            kind: 'video',
            previewUrl: '/videos/staged.mp4',
          }),
          { status: 200 },
        )
      }
      if (url.includes('/register-content') && init?.method === 'POST') {
        return new Response(JSON.stringify({ contentId: 'c-new-1', readyForSchedule: true }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    })
    global.fetch = fetchMock as unknown as typeof fetch

    render(
      <NewContentSheet
        products={[
          {
            id: 'prod-1',
            brand: 'Livou',
            name: 'Serum Glow C',
            shopeeLink: 'https://shopee.co.id/product/1/2',
            tiktokLink: null,
          },
        ]}
        picMembers={[{ id: 'pic-1', name: 'Admin Livou' }]}
        creatorSpaceSource={{
          id: 'sub-1',
          revision: 1,
          driveUrl: 'https://drive.google.com/file/d/FILE_ID_UI_001/view',
          creatorId: 'cr-1',
          creatorName: 'Creator Freelance A',
          brand: 'Livou',
        }}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(/sliceoflivou · S22 milik Abang \(Slot 1\/2\)/i)).toBeTruthy()
    })

    const selects = screen.getAllByLabelText('mock-select-input') as HTMLSelectElement[]
    fireEvent.change(selects[0]!, { target: { value: 'self_shoot' } })
    fireEvent.change(selects[2]!, { target: { value: 'sliceoflivou' } })

    const captionInput = (await screen.findByLabelText(/Caption Publikasi/i)) as HTMLTextAreaElement
    expect(captionInput.value).toContain('Wajib coba')
    fireEvent.change(captionInput, { target: { value: 'Caption khusus siap jadwal!' } })

    const addProdBtn = screen.getByRole('button', { name: /Tambah produk/i })
    fireEvent.click(addProdBtn)
    const prodOption = await screen.findByText('Serum Glow C')
    fireEvent.click(prodOption)

    // Shopee's cart is not active, so it is named and never offered; the other two are ready.
    expect((screen.getByRole('checkbox', { name: /Shopee/i }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Keranjang belum aktif')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Caption Kedua/i), { target: { value: 'Beli di sini' } })

    const save = screen.getByRole('button', { name: 'Simpan & Jadwalkan 2 Platform' })
    fireEvent.click(save)

    await waitFor(() => {
      const regCall = fetchMock.mock.calls.find(
        ([input, init]) => String(input).includes('/register-content') && init?.method === 'POST',
      )
      expect(regCall).toBeTruthy()
      const body = JSON.parse(String(regCall?.[1]?.body ?? '{}')) as Record<string, unknown>
      expect(body).toMatchObject({
        attemptId: 'att-1',
        expectedRevision: 1,
        productIds: ['prod-1'],
        picMemberId: 'pic-1',
        creationMethod: 'self_shoot',
        accountUsername: 'sliceoflivou',
        caption: 'Caption khusus siap jadwal!',
        preparePublication: true,
        secondCaption: 'Beli di sini',
      })
    })
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes('/schedule-all'))
      expect(JSON.parse(String(call?.[1]?.body ?? '{}'))).toEqual({ contentId: 'c-new-1', platforms: ['tiktok', 'facebook'] })
    })
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith(expect.stringMatching(/^Content tersimpan dan terjadwal .*09.00 WIB$/)))
  })

  it('copies the submitted slides by itself, shows them all, and lets a save wait for the rest', async () => {
    let status: Record<string, unknown> = { status: 'idle' }
    let starts = 0
    const registered: unknown[] = []
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/auth/identity')) return Response.json({ member: { id: 'pic-1' } })
      if (url.includes('/import-media')) {
        if (init?.method === 'POST') { starts += 1; status = { status: 'importing', attemptId: 'att-9' } }
        return Response.json(status)
      }
      if (url.includes('/register-content')) { registered.push(JSON.parse(String(init?.body))); return Response.json({ contentId: 'c-9' }) }
      return Response.json({ accounts: [], options: [] })
    }) as unknown as typeof fetch
    const file = (n: number) => `https://drive.google.com/file/d/SLIDE_FILE_${n}/view`
    render(
      <NewContentSheet
        products={[{ id: 'prod-1', brand: 'Livou', name: 'Serum Glow C', shopeeLink: 'https://shopee.co.id/product/1/2', tiktokLink: null }]}
        picMembers={[{ id: 'pic-1', name: 'Admin Livou' }]}
        creatorSpaceSource={{ id: 'sub-9', revision: 1, driveUrl: file(1), mediaLinks: [1, 2, 3].map(file), creatorId: 'cr-1', creatorName: 'Creator A', brand: 'Livou' }}
      />,
    )
    expect(screen.getAllByRole('button', { name: /^Foto \d dari 3$/ })).toHaveLength(3)
    await waitFor(() => expect(starts).toBe(1))
    expect(screen.queryByRole('button', { name: /Mulai Upload/i })).toBeNull()

    fireEvent.change((screen.getAllByLabelText('mock-select-input') as HTMLSelectElement[])[0]!, { target: { value: 'self_shoot' } })
    fireEvent.click(screen.getByRole('button', { name: /Tambah produk/i }))
    fireEvent.click(await screen.findByText('Serum Glow C'))
    fireEvent.click(screen.getByRole('button', { name: 'Simpan ke Library' }))
    await waitFor(() => expect(screen.getByText('Menunggu media selesai disalin…')).toBeTruthy())
    expect(registered).toHaveLength(0)

    status = { status: 'ready', attemptId: 'att-9', kind: 'photo', previewUrl: '/m/1', media: [1, 2, 3].map((n) => ({ name: `${n}.jpg`, kind: 'photo', url: `/m/${n}` })) }
    await waitFor(() => expect(registered).toHaveLength(1), { timeout: 4000 })
    expect(registered[0]).toMatchObject({ attemptId: 'att-9', productIds: ['prod-1'], creationMethod: 'self_shoot' })
    expect(starts).toBe(1)
  })

  it('stops a schedule that would ship without an affiliate link, and still allows saving unscheduled', async () => {
    const calls: string[] = []
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/api/auth/identity')) return Response.json({ member: { id: 'pic-1' } })
      if (url.includes('/api/options')) return Response.json({
        accounts: [{ id: 'acc-1', username: 'sliceoflivou', platform: 'threads', bufferReady: true }],
        options: [{ id: 'prod-1', affiliateShopeeLink: null }],
      })
      if (url.includes('/import-media')) return Response.json({ status: 'ready', attemptId: 'att-1', kind: 'video', previewUrl: '/videos/staged.mp4' })
      if (url.includes('/register-content')) return Response.json({ contentId: 'c-new-2' })
      return Response.json({})
    }) as unknown as typeof fetch
    render(
      <NewContentSheet
        products={[{ id: 'prod-1', brand: 'Livou', name: 'Serum Glow C', shopeeLink: 'https://shopee.co.id/product/1/2', tiktokLink: null }]}
        picMembers={[{ id: 'pic-1', name: 'Admin Livou' }]}
        creatorSpaceSource={{ id: 'sub-1', revision: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_UI_001/view', creatorId: 'cr-1', creatorName: 'Creator A', brand: 'Livou' }}
      />,
    )
    await screen.findByText('sliceoflivou')
    const selects = screen.getAllByLabelText('mock-select-input') as HTMLSelectElement[]
    fireEvent.change(selects[0]!, { target: { value: 'self_shoot' } })
    fireEvent.change(selects[2]!, { target: { value: 'sliceoflivou' } })
    fireEvent.click(screen.getByRole('button', { name: /Tambah produk/i }))
    fireEvent.click(await screen.findByText('Serum Glow C'))
    await waitFor(() => expect(screen.getByText('Belum ada link affiliate')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Simpan & Jadwalkan 1 Platform' }))
    expect(await screen.findByText(/Belum ada link affiliate Shopee untuk Serum Glow C/)).toBeTruthy()
    expect(calls.some((url) => url.includes('/register-content'))).toBe(false)

    fireEvent.keyDown(screen.getByRole('button', { name: 'Jadwal' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Simpan tanpa jadwal' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simpan ke Library' }))
    await waitFor(() => expect(calls.some((url) => url.includes('/register-content'))).toBe(true))
    expect(calls.some((url) => url.includes('/schedule-all'))).toBe(false)
  })
})

describe('UX P1 — Error alerts & Weekly Planner robustness', () => {
  it('shows destructive Alert with Coba lagi instead of false empty state in MobileScheduleTimelinePanel', async () => {
    let fail = true
    const fetchMock = vi.fn(async () => {
      if (fail) {
        return new Response(JSON.stringify({ error: 'Timeline gagal dimuat' }), { status: 500 })
      }
      return new Response(JSON.stringify({ devices: [], upcoming: [], history: [] }), { status: 200 })
    })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<MobileScheduleTimelinePanel canEdit active />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Timeline gagal dimuat')
    expect(screen.queryByText(/Belum ada jadwal aktif/i)).toBeNull()

    fail = false
    fireEvent.click(screen.getByRole('button', { name: /Coba lagi/i }))

    await waitFor(() => {
      expect(screen.getByText(/Belum ada jadwal aktif/i)).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  it('handles planner error state, off-hour blocks, next-week batchStartDate sync, and deviceFilter selection pruning', async () => {
    const makeWeek = (startDate: string, includeOffHourBlock: boolean): MobileWeeklyPlannerResponse => ({
      startDate,
      days: [
        {
          date: startDate,
          label: `Sen, ${startDate}`,
          shortLabel: `Sen ${startDate.slice(8)}`,
          scheduledBlockCount: includeOffHourBlock ? 1 : 0,
          scheduledItemCount: includeOffHourBlock ? 1 : 0,
        },
      ],
      devices: [
        {
          id: 'dev-1',
          name: 'HP Satu',
          live: true,
          batteryPercent: 80,
          freeStorageMb: 4000,
          screenLocked: false,
          slot1Username: 'akun1',
          slot2Username: null,
        },
        {
          id: 'dev-2',
          name: 'HP Dua',
          live: true,
          batteryPercent: 90,
          freeStorageMb: 5000,
          screenLocked: false,
          slot1Username: 'akun2',
          slot2Username: null,
        },
      ],
      blocks: includeOffHourBlock
        ? [
            {
              deviceId: 'dev-1',
              date: startDate,
              hour: 23,
              accountUsername: 'akun1',
              slotNumber: 1,
              items: [
                {
                  id: 'blk-23',
                  queueId: 'q-23',
                  jobKind: 'content_upload',
                  contentId: 'c-23',
                  contentCode: '923-R',
                  platform: 'tiktok',
                  deviceId: 'dev-1',
                  deviceName: 'HP Satu',
                  scheduledAt: `${startDate}T16:10:00.000Z`,
                  wibMinute: '23:10',
                  wibEndMinute: '23:25',
                  status: 'progress',
                  isExecuting: false,
                },
              ],
            },
          ]
        : [],
      candidates: [
        {
          contentId: 'cand-1',
          contentCode: '101-R',
          jenis: 'reel',
          label: 'Konten HP 1',
          accountUsername: 'akun1',
          deviceId: 'dev-1',
          deviceName: 'HP Satu',
          slotNumber: 1,
          captionReady: true,
          missingLinkCount: 0,
          pendingPlatforms: ['tiktok'],
          ready: true,
          notReadyReason: null,
        },
        {
          contentId: 'cand-2',
          contentCode: '102-R',
          jenis: 'reel',
          label: 'Konten HP 2',
          accountUsername: 'akun2',
          deviceId: 'dev-2',
          deviceName: 'HP Dua',
          slotNumber: 1,
          captionReady: true,
          missingLinkCount: 0,
          pendingPlatforms: ['tiktok'],
          ready: true,
          notReadyReason: null,
        },
        {
          contentId: 'cand-3',
          contentCode: '103-R',
          jenis: 'reel',
          label: 'Konten Belum Siap',
          accountUsername: 'akun1',
          deviceId: 'dev-1',
          deviceName: 'HP Satu',
          slotNumber: 1,
          captionReady: false,
          missingLinkCount: 0,
          pendingPlatforms: ['tiktok'],
          ready: false,
          notReadyReason: 'Caption belum diisi',
        },
      ],
    })

    let failFirst = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ planned: [], skipped: [] }), { status: 200 })
      }
      if (failFirst) {
        failFirst = false
        return new Response(JSON.stringify({ error: 'Planner error sementara' }), { status: 500 })
      }
      if (url.includes('startDate=2099-12-08')) {
        return new Response(JSON.stringify(makeWeek('2099-12-08', false)), { status: 200 })
      }
      return new Response(JSON.stringify(makeWeek('2099-12-01', true)), { status: 200 })
    })
    global.fetch = fetchMock as unknown as typeof fetch

    const onOpenContent = vi.fn()
    render(<MobileWeeklyPlannerPanel canEdit active inline onOpenContent={onOpenContent} />)

    // 1. Failed fetch renders Alert + Coba lagi instead of false empty HP message
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Planner error sementara')
    expect(screen.queryByText(/Belum ada HP kantor yang terhubung/i)).toBeNull()

    // 2. Retry succeeds and renders off-hour 23:00 row + block 923-R
    fireEvent.click(screen.getByRole('button', { name: /Coba lagi/i }))
    expect(await screen.findByText('23:00')).toBeTruthy()
    expect(screen.getByText('923-R')).toBeTruthy()

    // 3. Navigate "7 Hari Depan" -> weekStart becomes 2099-12-08
    fireEvent.click(screen.getByRole('button', { name: /7 Hari Depan/i }))
    await waitFor(() => {
      expect(screen.getByText('Sen 08')).toBeTruthy()
    })

    // 4. Open Auto-Fill, select all ready (cand-1 & cand-2), switch deviceFilter to dev-1 -> prunes cand-2
    fireEvent.click(screen.getByRole('button', { name: /Auto-Fill/i }))
    fireEvent.click(await screen.findByRole('button', { name: /Pilih Semua Siap \(2\)/i }))
    expect(screen.getByRole('button', { name: /Terapkan Batch \(2\)/i })).toBeTruthy()

    // First mocked select inside dialog (after gridDeviceFilter select) is Filter HP
    const selects = screen.getAllByLabelText('mock-select-input') as HTMLSelectElement[]
    // selects[0] = gridDeviceFilter, selects[1] = dialog deviceFilter
    fireEvent.change(selects[1]!, { target: { value: 'dev-1' } })

    expect(screen.getByRole('button', { name: /Terapkan Batch \(1\)/i })).toBeTruthy()

    // 5. Simulasi Jadwal submits synced 2099-12-08 and only pruned cand-1
    fireEvent.click(screen.getByRole('button', { name: /Simulasi Jadwal/i }))
    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
      expect(postCall).toBeTruthy()
      const payload = JSON.parse(String(postCall?.[1]?.body ?? '{}')) as {
        startDate?: string
        contentIds?: string[]
      }
      expect(payload.startDate).toBe('2099-12-08')
      expect(payload.contentIds).toEqual(['cand-1'])
    })

    // 6. Clicking "Lengkapi" triggers onOpenContent without hard reload
    fireEvent.click(screen.getByRole('link', { name: /Lengkapi/i }))
    expect(onOpenContent).toHaveBeenCalledWith('cand-3')
  })
})
