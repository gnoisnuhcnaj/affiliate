// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NewContentSheet } from '@/components/content-upload-sheet'
import { TikTokCartScheduleSheet } from '@/components/tiktok-cart-schedule-sheet'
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
  it('shows auto-rendered Caption Publikasi when Akun Konten is picked and posts preparePublication=true', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/api/auth/identity')) {
        return new Response(JSON.stringify({ member: { id: 'pic-1', name: 'Admin Livou' } }), { status: 200 })
      }
      if (url.includes('/api/options?scope=content')) {
        return new Response(
          JSON.stringify({
            accounts: [{ id: 'acc-1', username: '@sliceoflivou', platform: 'tiktok' }],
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

    fireEvent.click(screen.getByRole('button', { name: /Simpan Register/i }))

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
      })
    })
  })
})
