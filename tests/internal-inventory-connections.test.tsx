// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
import type { DeviceAccountSlotView } from '@/lib/device-slot-types'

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

it('shows 2-slot capacity per device, validates & assigns an account identity, and unassigns via AlertDialog', async () => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {}
  }

  let deviceSlots: DeviceAccountSlotView[] = [
    {
      deviceId: 'device',
      deviceName: 'Office Android',
      deviceState: 'device',
      deviceLastSeenAt: row.devices[0].lastSeenAt,
      bridgeId,
      bridgeName: 'Office PC',
      bridgeRevoked: false,
      identityUsername: 'sliceoflivou',
      slotNumber: 1,
      platforms: ['facebook', 'instagram', 'shopee', 'tiktok'],
      accountIds: ['acc-1'],
      createdAt: '2026-12-04T00:00:00.000Z',
      updatedAt: '2026-12-04T00:00:00.000Z',
    },
  ]

  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
      const parsed = JSON.parse(String(init.body)) as { action: string; identityUsername: string; slotNumber?: 1 | 2 }
      if (parsed.action === 'assign') {
        deviceSlots = [
          ...deviceSlots,
          {
            deviceId: 'device',
            deviceName: 'Office Android',
            deviceState: 'device',
            deviceLastSeenAt: row.devices[0].lastSeenAt,
            bridgeId,
            bridgeName: 'Office PC',
            bridgeRevoked: false,
            identityUsername: parsed.identityUsername,
            slotNumber: parsed.slotNumber ?? 2,
            platforms: ['shopee', 'tiktok'],
            accountIds: ['acc-2'],
            createdAt: '2026-12-04T00:00:00.000Z',
            updatedAt: '2026-12-04T00:00:00.000Z',
          },
        ]
        return Response.json({ ok: true, deviceId: 'device', identityUsername: parsed.identityUsername, slotNumber: 2, changed: true })
      }
      if (parsed.action === 'unassign') {
        deviceSlots = deviceSlots.filter((s) => s.identityUsername !== parsed.identityUsername)
        return Response.json({ ok: true, removed: true, deviceId: 'device', slotNumber: 2 })
      }
    }
    if (url === '/api/internal-inventory/device-slots') {
      return Response.json({
        maxSlotsPerDevice: 2,
        slotsByDevice: { device: deviceSlots },
        identities: [
          {
            identityUsername: 'sliceoflivou',
            platforms: ['facebook', 'instagram', 'shopee', 'tiktok'],
            accountIds: ['acc-1'],
            deviceId: deviceSlots.some((s) => s.identityUsername === 'sliceoflivou') ? 'device' : null,
            deviceName: 'Office Android',
            deviceState: 'device',
            deviceLastSeenAt: row.devices[0].lastSeenAt,
            bridgeName: 'Office PC',
            bridgeRevoked: false,
            slotNumber: 1,
          },
          {
            identityUsername: 'xyz',
            platforms: ['shopee', 'tiktok'],
            accountIds: ['acc-2'],
            deviceId: deviceSlots.some((s) => s.identityUsername === 'xyz') ? 'device' : null,
            deviceName: deviceSlots.some((s) => s.identityUsername === 'xyz') ? 'Office Android' : null,
            deviceState: 'device',
            deviceLastSeenAt: row.devices[0].lastSeenAt,
            bridgeName: 'Office PC',
            bridgeRevoked: false,
            slotNumber: deviceSlots.some((s) => s.identityUsername === 'xyz') ? 2 : null,
          },
        ],
      })
    }
    return Response.json({ connections: [row] })
  })
  vi.stubGlobal('fetch', fetcher)

  render(<InternalInventoryConnections />)
  await screen.findByText('@sliceoflivou')
  expect(screen.getByText('1/2 akun')).toBeTruthy()
  expect(screen.getByText('Slot 2 · Kosong')).toBeTruthy()

  // Open assign dialog on Slot 2 and validate required selection on submit
  fireEvent.click(screen.getByRole('button', { name: 'Pasang Akun ke Office Android Slot 2' }))
  const dialog = await screen.findByRole('dialog')
  const saveBtn = within(dialog).getByRole('button', { name: 'Simpan' })
  expect(saveBtn.hasAttribute('disabled')).toBe(false)
  fireEvent.click(saveBtn)
  expect(await within(dialog).findByText('Pilih akun yang akan dipasang.')).toBeTruthy()

  // Select @xyz and submit
  fireEvent.click(within(dialog).getByRole('combobox'))
  fireEvent.click(await screen.findByRole('option', { name: /@xyz/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }))

  await screen.findByText('@xyz')
  expect(screen.getByText('Penuh (2/2)')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Pasang Akun/ })).toBeNull()

  // Unassign @xyz via AlertDialog
  fireEvent.click(screen.getByRole('button', { name: 'Lepas @xyz dari Office Android' }))
  const alertDialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(alertDialog).getByRole('button', { name: 'Lepas akun' }))

  await screen.findByText('1/2 akun')
  await waitFor(() => expect(screen.queryByText('@xyz')).toBeNull())
})
