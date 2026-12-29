// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SmoothAccordion } from '@/components/accounts-shared-ui'
import { DeviceFlowPanel } from '@/components/device-flow-panel'
import type { LastPhoneJob } from '@/lib/phone-job-status'
import type { DeviceFlowView, FlowRunView, FlowVersionView } from '@/lib/mobile-flow-types'

const AT = '2099-12-10T03:00:00.000Z'
const STEPS: FlowVersionView['steps'] = [
  { id: 'buka', title: 'Buka postingan', action: { do: 'open_post' } },
  { id: 'baca', title: 'Baca jumlah tayangan', action: { do: 'read', metric: 'views', target: ['tayangan'] } },
]

const version = (input: Partial<FlowVersionView> = {}): FlowVersionView => ({
  id: 'f1', version: 1, status: 'draft', steps: STEPS, note: null, createdBy: 'Claude', createdAt: AT,
  testedAt: null, activatedAt: null, activatedBy: null, lastSuccessAt: null, broken: null, ...input,
})
const run = (input: Partial<FlowRunView> = {}): FlowRunView => ({
  id: 'r1', mode: 'learn', status: 'running', flowId: null, metrics: null, message: null, screenshotKey: null, post: null, mediaReady: false,
  createdAt: AT, updatedAt: AT, finishedAt: null,
  steps: [
    { id: 'buka', title: 'Buka postingan', status: 'ok' },
    { id: 'baca', title: 'Baca jumlah tayangan', status: 'running', message: 'Mencari angka di layar' },
  ],
  ...input,
})

let flow: DeviceFlowView
/** What the website answers about connected agents; null when phone control is off. */
let agents: { mcpUrl: string; grants: { id: string; scope: string; clientName: string; deviceNames: string[] }[] } | null
const posts: unknown[] = []
const copied = vi.fn(async () => undefined)

beforeEach(() => {
  flow = { deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics', versions: [], run: null }
  agents = null
  posts.length = 0
  copied.mockClear()
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ ok: true })
      }
      if (_url.includes('/api/agent-mcp/')) return agents ? Response.json(agents) : new Response(null, { status: 503 })
      return Response.json({ flows: [flow] })
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function show(next: Partial<DeviceFlowView>, props: { live?: boolean; lastJob?: LastPhoneJob } = {}) {
  flow = { ...flow, ...next }
  render(
    <SmoothAccordion type="single" defaultValue={flow.kind}>
      <DeviceFlowPanel
        deviceId="hp-a" displayName="HP Rina" platform="shopee" platformLabel="Shopee"
        kind={flow.kind} lastJob={props.lastJob} live={props.live ?? true} onChanged={() => undefined}
      />
    </SmoothAccordion>,
  )
  await vi.waitFor(() => expect(screen.queryByText('Memuat…')).toBeNull())
}

describe('DeviceFlowPanel', () => {
  it('copies a command for Claude Code that names the phone, then waits for the agent', async () => {
    await show({})
    expect(screen.getByText('Belum dicoba')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Kalibrasi dengan Claude' }))
    expect(copied).toHaveBeenCalledWith(expect.stringMatching(/Shopee di HP "HP Rina" \(device hp-a, platform shopee, kind read_metrics\).*livou_try_phone_flow/))
    expect(await screen.findByText('Menunggu Claude')).toBeTruthy()
  })

  it('lets a new phone try by itself, without Claude', async () => {
    agents = { mcpUrl: 'https://example.test/mcp', grants: [] }
    await show({})
    fireEvent.click(screen.getByRole('button', { name: 'Coba di HP ini' }))
    await vi.waitFor(() => expect(posts).toEqual([{ action: 'try', deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics' }]))
  })

  it('asks to connect Claude first, and offers calibration as soon as that is done', async () => {
    agents = { mcpUrl: 'https://example.test/mcp', grants: [] }
    await show({})
    fireEvent.click(await screen.findByRole('button', { name: 'Hubungkan Claude' }))
    expect(copied).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    agents = { ...agents, grants: [{ id: 'g1', scope: 'devices:control', clientName: 'Claude', deviceNames: ['HP Rina'] }] }
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(await screen.findByRole('button', { name: 'Kalibrasi dengan Claude' })).toBeTruthy()
  })

  it('shows each step with its state while Claude is learning', async () => {
    await show({ run: run() })
    expect(screen.getByText('Claude sedang belajar')).toBeTruthy()
    const rows = screen.getAllByRole('listitem')
    expect(within(rows[0]).getByLabelText('Berhasil')).toBeTruthy()
    expect(within(rows[1]).getByLabelText('Sedang berjalan')).toBeTruthy()
    expect(within(rows[1]).getByText('Mencari angka di layar')).toBeTruthy()
    // Starting a second session would throw away the one in progress.
    expect(screen.queryByRole('button', { name: /Kalibrasi/ })).toBeNull()
  })

  it('points at the broken step, shows the phone screen, and offers recalibration', async () => {
    await show({
      versions: [version({ status: 'active', testedAt: AT, broken: { stepId: 'baca', message: 'Tidak ditemukan', at: AT } })],
      run: run({
        mode: 'live', status: 'failed', screenshotKey: 'private/mobile-screenshots/abc.png',
        steps: [
          { id: 'buka', title: 'Buka postingan', status: 'ok' },
          { id: 'baca', title: 'Baca jumlah tayangan', status: 'failed', message: '"tayangan" tidak ditemukan di layar' },
        ],
      }),
    })
    expect(screen.getByText('Perlu kalibrasi')).toBeTruthy()
    const broken = screen.getAllByRole('listitem')[1]
    expect(within(broken).getByLabelText('Gagal')).toBeTruthy()
    expect(within(broken).getByText('"tayangan" tidak ditemukan di layar')).toBeTruthy()
    expect(screen.getByAltText('Layar HP saat berhenti').getAttribute('src')).toBe(
      '/api/mobile-upload/screenshots/private/mobile-screenshots/abc.png',
    )
    expect(screen.getByRole('button', { name: 'Kalibrasi ulang' })).toBeTruthy()
  })

  it('lets a person switch on a version that passed, after seeing the numbers it read', async () => {
    await show({
      versions: [version({ id: 'f2', version: 2, testedAt: AT }), version({ status: 'active', testedAt: AT })],
      run: run({ mode: 'test', status: 'passed', metrics: { views: 1234 }, steps: [], post: { contentCode: '012-R', link: 'https://id.shp.ee/x' } }),
    })
    expect(screen.getByText('Siap dipakai')).toBeTruthy()
    expect(screen.getByText('Views 1.234')).toBeTruthy()
    expect(screen.getByRole('link', { name: '012-R' }).getAttribute('href')).toBe('https://id.shp.ee/x')
    fireEvent.click(screen.getByRole('button', { name: 'Pakai versi ini' }))
    await vi.waitFor(() => expect(posts).toEqual([{ action: 'activate', flowId: 'f2' }]))
  })

  it('goes back to an older version and keeps the live one when a newer attempt fails', async () => {
    await show({
      versions: [
        version({ id: 'f3', version: 3, broken: { stepId: 'baca', message: null, at: AT } }),
        version({ id: 'f2', version: 2, status: 'active', testedAt: AT }),
        version({ id: 'f1', version: 1, status: 'archived', testedAt: AT }),
      ],
      run: run({ mode: 'test', status: 'failed' }),
    })
    expect(screen.getByText('Aktif · v2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pakai versi 1' }))
    await vi.waitFor(() => expect(posts).toEqual([{ action: 'activate', flowId: 'f1' }]))
  })

  it('does not start anything on a phone that is offline', async () => {
    await show({ versions: [version()] }, { live: false })
    expect((screen.getByRole('button', { name: 'Kalibrasi ulang' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Uji lagi' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/HP sedang offline/)).toBeTruthy()
  })

  describe('for uploads', () => {
    const job = (input: Partial<LastPhoneJob>): LastPhoneJob => ({
      deviceId: 'hp-a', platform: 'shopee', jobKind: 'content_upload', outcome: 'published',
      failureCode: null, message: null, at: AT, ...input,
    })
    const upload = { kind: 'upload_post' as const }

    it('only claims what the last real upload proved', async () => {
      await show(upload)
      expect(screen.getByText('Belum dicoba')).toBeTruthy()
      cleanup()
      await show(upload, { lastJob: job({}) })
      expect(screen.getByText('Terakhir berhasil')).toBeTruthy()
      cleanup()
      await show(upload, {
        lastJob: job({ outcome: 'failed', failureCode: 'create_entry_not_found', message: 'Tombol buat tidak ditemukan.' }),
      })
      expect(screen.getByText('Terakhir gagal')).toBeTruthy()
      expect(screen.getByText(/Tombol buat tidak ditemukan\. Coba dulu di HP ini/)).toBeTruthy()
    })

    it('says the example video is on its way, and that Posting stays locked', async () => {
      await show({ ...upload, run: run() })
      expect(screen.getByText('Menyiapkan contoh')).toBeTruthy()
      cleanup()
      await show({ ...upload, run: run({ mediaReady: true }) })
      expect(screen.getByText(/Tombol Posting terkunci/)).toBeTruthy()
    })

    it('says what the phone is asking, so somebody can answer it there', async () => {
      const message = 'Menunggu jawaban di layar HP: "Izinkan TikTok merekam audio?"'
      await show({ ...upload, run: run({ mode: 'test', steps: [{ id: 'buat', title: 'Buat video', status: 'running', message }] }) })
      expect(screen.getByText('Butuh jawaban')).toBeTruthy()
      expect(screen.getByText(/Izinkan TikTok merekam audio\?" Setelah dijawab, ujinya lanjut sendiri/)).toBeTruthy()
    })

    it('shows the last screen and asks before a flow may publish', async () => {
      await show({
        ...upload,
        versions: [version({ testedAt: AT })],
        run: run({
          mode: 'test', status: 'passed', steps: [], screenshotKey: 'private/mobile-screenshots/ok.png',
          post: { contentCode: '001-R', link: null },
        }),
      })
      expect(screen.getByAltText('Layar terakhir sebelum Posting')).toBeTruthy()
      expect(screen.getByText(/· 001-R/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Pakai versi ini' }))
      expect(posts).toEqual([])
      const dialog = await screen.findByRole('alertdialog')
      expect(within(dialog).getByText(/tayang ke publik/)).toBeTruthy()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Pakai versi ini' }))
      await vi.waitFor(() => expect(posts).toEqual([{ action: 'activate', flowId: 'f1' }]))
    })
  })
})
