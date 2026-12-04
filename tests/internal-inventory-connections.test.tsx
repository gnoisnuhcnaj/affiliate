// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'

vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { accountLevel: 'admin' } }) }))
vi.mock('@/components/native-agent-access', () => ({ NativeAgentAccess: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const bridgeId = 'a'.repeat(21)
const row = {
  id: bridgeId,
  name: 'Office PC',
  paired: true,
  pairingExpiresAt: null,
  lastSeenAt: new Date().toISOString(),
  revokedAt: null,
  devices: [{ id: 'device', name: 'Office Android', state: 'device', lastSeenAt: new Date().toISOString() }],
}

it('opens 2-step pairing dialog, validates empty name on click, and sends only the entered name', async () => {
  const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    Response.json(
      init?.method === 'POST'
        ? { pairing: { origin: 'https://example.test', bridgeId, code: `wpair_${'b'.repeat(32)}` }, expiresAt: '2099-01-01T00:00:00Z' }
        : { connections: [], installerVersion: '0.1.2' },
    ),
  )
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Belum ada komputer yang dipasangkan.')

  fireEvent.click(screen.getByRole('button', { name: '+ Hubungkan PC' }))
  expect(await screen.findByText('Unduh Affiliate Phone Connector untuk Windows (.exe)')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Lanjut ke pairing' }))

  const create = await screen.findByRole('button', { name: 'Buat pairing Windows' })
  expect(create.hasAttribute('disabled')).toBe(false)
  fireEvent.click(create)
  expect(screen.getByText('Isi nama komputer, maksimal 100 karakter.')).toBeTruthy()
  expect(fetcher.mock.calls.every(([, init]) => !init?.method)).toBe(true)

  fireEvent.change(screen.getByLabelText('Nama komputer'), { target: { value: 'Office PC' } })
  fireEvent.click(create)
  await screen.findByRole('button', { name: 'Unduh pairing internal' })
  expect(fetcher).toHaveBeenCalledWith(
    '/api/internal-inventory/connections',
    expect.objectContaining({ body: JSON.stringify({ action: 'create', name: 'Office PC' }) }),
  )
})

it('distinguishes an unavailable workspace (503) from an empty or offline device list', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
  render(<InternalInventoryConnections />)
  await screen.findByText('Koneksi perangkat belum tersedia untuk workspace ini.')
  expect(screen.queryByRole('button', { name: '+ Hubungkan PC' })).toBeNull()
  expect(screen.queryByText('Belum ada komputer yang dipasangkan.')).toBeNull()
})

it('revokes via DropdownMenu -> AlertDialog confirmation and refetches status after success', async () => {
  let revoked = false
  const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      revoked = true
      return Response.json({ revoked: true })
    }
    return Response.json({ connections: [{ ...row, revokedAt: revoked ? new Date().toISOString() : null }] })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Terhubung')
  expect(screen.getByText('Siap')).toBeTruthy()

  // Open DropdownMenu -> Cabut koneksi -> cancel in AlertDialog.
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Aksi koneksi Office PC' }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Cabut koneksi' }))
  const dialog1 = await screen.findByRole('alertdialog')
  expect(within(dialog1).getByText('Cabut koneksi Windows?')).toBeTruthy()
  fireEvent.click(within(dialog1).getByRole('button', { name: 'Batal' }))
  expect(revoked).toBe(false)
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

  // Reopen DropdownMenu -> Cabut koneksi -> confirm revoke.
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Aksi koneksi Office PC' }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Cabut koneksi' }))
  const dialog2 = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog2).getByRole('button', { name: 'Cabut koneksi' }))

  await screen.findByText('Dicabut')
  expect(fetcher).toHaveBeenCalledWith(
    '/api/internal-inventory/connections',
    expect.objectContaining({ body: JSON.stringify({ action: 'revoke', bridgeId }) }),
  )
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.queryByText('Terhubung')).toBeNull()
})

it('hides previously loaded status when a later refresh is denied', async () => {
  const fetcher = vi.fn(async () => Response.json({ connections: [row] }))
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Terhubung')
  fetcher.mockResolvedValue(new Response(null, { status: 403 }))
  fireEvent.click(screen.getByRole('button', { name: 'Muat ulang koneksi' }))
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Terhubung')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Aksi koneksi Office PC' })).toBeNull()
})

it('does not call stale inventory online and shows load failures without fabricating connection success', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        connections: [{
          ...row,
          lastSeenAt: '2000-01-01T00:00:00Z',
          devices: [{ ...row.devices[0], lastSeenAt: '2000-01-01T00:00:00Z' }],
        }],
      }),
    ),
  )
  const view = render(<InternalInventoryConnections />)
  const offlineBadges = await screen.findAllByText('Offline')
  expect(offlineBadges.length).toBeGreaterThanOrEqual(2)
  expect(screen.queryByText('Terhubung')).toBeNull()
  expect(screen.queryByText('Siap')).toBeNull()
  view.unmount()

  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
  render(<InternalInventoryConnections />)
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Terhubung')).toBeNull()
})
