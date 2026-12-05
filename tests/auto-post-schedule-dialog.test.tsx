// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AutoPostScheduleDialog } from '@/components/auto-post-schedule-dialog'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const target = { queueId: 'queue-a', expectedRevision: 4 }
const calendar = {
  account: { id: 'account-a', username: 'brand-a', platform: 'threads' },
  entries: [{ queueId: 'other', contentId: 'content-a', contentCode: 'C001', scheduledAt: '2099-11-03T02:00:00.000Z', status: 'progress', thumbnailUrl: null }],
}
function setup() {
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => Response.json(init?.method === 'POST' ? { ok: true, stage: 'progress' } : calendar))
  vi.stubGlobal('fetch', fetchMock)
  const onClose = vi.fn()
  const onSubmitted = vi.fn()
  render(<AutoPostScheduleDialog target={target} onClose={onClose} onSubmitted={onSubmitted} />)
  return { fetchMock, onClose, onSubmitted }
}

describe('Auto Post scheduling dialog', () => {
  it('loads the calendar for the clicked queue without immediately dispatching', async () => {
    const { fetchMock } = setup()
    await screen.findByText('threads · @brand-a')
    expect(String(fetchMock.mock.calls[0][0])).toContain('queueId=queue-a')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    expect(screen.queryByText('Posting sekarang')).toBeNull()
  })
  it('keeps submit clickable and shows required time feedback', async () => {
    const { fetchMock } = setup()
    await screen.findByText('threads · @brand-a')
    const submit = screen.getByRole('button', { name: 'Jadwalkan' }) as HTMLButtonElement
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)
    expect(screen.getByText('Pilih jam posting.')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })
  it('submits a future date and WIB time as UTC with the captured revision', async () => {
    const { fetchMock, onClose, onSubmitted } = setup()
    await screen.findByText('threads · @brand-a')
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2099-11-03' } })
    fireEvent.change(screen.getByLabelText('Jam posting (WIB)'), { target: { value: '19:30' } })
    expect(await screen.findByText('C001')).toBeTruthy()
    expect(screen.getByText('09.00 WIB')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledOnce())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ queueId: 'queue-a', expectedRevision: 4, scheduledAt: '2099-11-03T12:30:00.000Z' })
    expect(onClose).toHaveBeenCalledOnce()
  })
  it('rejects past schedules without a network dispatch', async () => {
    const { fetchMock } = setup()
    await screen.findByText('threads · @brand-a')
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2020-01-01' } })
    fireEvent.change(screen.getByLabelText('Jam posting (WIB)'), { target: { value: '19:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    expect(screen.getByText('Jadwal harus berada di masa depan.')).toBeTruthy()
    expect(screen.getByLabelText('Jam posting (WIB)').getAttribute('aria-invalid')).toBe('true')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })
  it('shows calendar errors with retry and never treats a failed calendar as empty', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ error: 'Akun tidak tersedia' }, { status: 409 })).mockResolvedValue(Response.json(calendar))
    vi.stubGlobal('fetch', fetchMock)
    render(<AutoPostScheduleDialog target={target} onClose={vi.fn()} onSubmitted={vi.fn()} />)
    expect(await screen.findByText('Akun tidak tersedia')).toBeTruthy()
    expect(screen.queryByText('Belum ada Content terjadwal pada tanggal ini.')).toBeNull()
    const current = (screen.getByLabelText('Tanggal posting') as HTMLInputElement).value
    const alternateDay = `${current.slice(0, 8)}${current.endsWith('01') ? '02' : '01'}`
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: alternateDay } })
    expect(screen.getByText('Akun tidak tersedia')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText('threads · @brand-a')).toBeTruthy()
  })
  it('switches the displayed month and clears stale account entries while loading', async () => {
    const { fetchMock } = setup()
    await screen.findByText('threads · @brand-a')
    const initialMonth = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost').searchParams.get('month')
    fireEvent.click(screen.getByRole('button', { name: 'Go to the Next Month' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => new URL(String(url), 'http://localhost').searchParams.get('month') !== initialMonth)).toBe(true))
    expect(screen.queryByText('C001')).toBeNull()
  })
  it('never flashes a previous month list under a new month while its request is pending', async () => {
    const { fetchMock } = setup()
    await screen.findByText('threads · @brand-a')
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2099-11-03' } })
    await screen.findByText('C001')
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Go to the Next Month' }))
    expect(screen.queryByText('C001')).toBeNull()
    expect(screen.getByText('Memuat jadwal…')).toBeTruthy()
    expect(screen.queryByText('Belum ada Content terjadwal pada tanggal ini.')).toBeNull()
  })
  it('marks a lost POST response as uncertain and closes to prevent blind resend', async () => {
    const { fetchMock, onClose, onSubmitted } = setup()
    await screen.findByText('threads · @brand-a')
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2099-11-03' } })
    fireEvent.change(screen.getByLabelText('Jam posting (WIB)'), { target: { value: '19:30' } })
    await screen.findByText('C001')
    fetchMock.mockImplementation(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') throw new Error('network lost')
      return Response.json(calendar)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(onSubmitted).toHaveBeenCalledOnce()
  })
  it('does not close or claim success when provider refuses the schedule', async () => {
    const { fetchMock, onClose, onSubmitted } = setup()
    await screen.findByText('threads · @brand-a')
    fetchMock.mockImplementation(async (_url: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST' ? Response.json({ error: 'Materi sudah berubah' }, { status: 409 }) : Response.json(calendar))
    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2099-11-03' } })
    fireEvent.change(screen.getByLabelText('Jam posting (WIB)'), { target: { value: '19:30' } })
    await screen.findByText('C001')
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    expect(await screen.findByText('Materi sudah berubah')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()
  })
  it('shows live HP status, preset WIB slots, device busy entries, and blocks <15m same-HP collisions', async () => {
    const mobileCalendar = {
      account: { id: 'account-slice', username: '@sliceoflivou', platform: 'tiktok' },
      entries: [],
      device: {
        id: 'dev-a',
        name: 'HP A',
        state: 'device',
        lastSeenAt: new Date().toISOString(),
        bridgeName: 'Windows PC',
        slotNumber: 1 as const,
      },
      deviceBusyEntries: [
        {
          queueId: 'queue-xyz',
          contentId: 'content-xyz',
          contentCode: '020-S',
          accountId: 'account-xyz',
          accountUsername: 'xyz',
          platform: 'instagram',
          scheduledAt: '2099-11-03T02:00:00.000Z', // 09:00 WIB
          status: 'progress',
        },
      ],
    }
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
      Response.json(init?.method === 'POST' ? { ok: true, stage: 'progress' } : mobileCalendar),
    )
    vi.stubGlobal('fetch', fetchMock)
    const onClose = vi.fn()
    const onSubmitted = vi.fn()
    render(<AutoPostScheduleDialog target={target} onClose={onClose} onSubmitted={onSubmitted} />)

    await screen.findByText('tiktok · @sliceoflivou')
    expect(screen.getByText('HP A')).toBeTruthy()
    expect(screen.getByText('Slot 1/2')).toBeTruthy()
    expect(screen.getByText('Terhubung')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Tanggal posting'), { target: { value: '2099-11-03' } })
    expect(await screen.findByText('Jam sibuk HP A')).toBeTruthy()
    expect(screen.getByText('@xyz · instagram')).toBeTruthy()
    expect(screen.getByText('HP sibuk')).toBeTruthy()
    expect(screen.getByRole('button', { name: '09:00 · Sibuk' })).toBeTruthy()

    // Trying to submit 09:05 WIB collides with @xyz at 09:00 WIB on HP A
    fireEvent.change(screen.getByLabelText('Jam posting (WIB)'), { target: { value: '09:05' } })
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    expect(screen.getByText(/Jam ini bentrok di HP A dengan @xyz/i)).toBeTruthy()
    expect(screen.getByLabelText('Jam posting (WIB)').getAttribute('aria-invalid')).toBe('true')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)

    // Clicking an open preset WIB slot (11:00) fills the time and submits cleanly
    fireEvent.click(screen.getByRole('button', { name: '11:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan' }))
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledOnce())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      queueId: 'queue-a',
      expectedRevision: 4,
      scheduledAt: '2099-11-03T04:00:00.000Z',
    })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
