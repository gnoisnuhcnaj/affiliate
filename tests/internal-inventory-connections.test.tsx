// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
import type {
  AssignablePlatformAccountView,
  DevicePlatformAccountSlotView,
} from '@/lib/device-slot-types'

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

it('revokes via Collapsible PC Bridge -> DropdownMenu -> AlertDialog confirmation and refetches status after success', async () => {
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
  await screen.findByText('Office Android')

  // Expand PC Bridge section to access bridge status and revoke action.
  fireEvent.click(screen.getByRole('button', { name: /Koneksi PC Bridge/ }))
  await screen.findByText('Terhubung')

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
  expect(screen.getByText('Belum ada HP Android yang terdeteksi.')).toBeTruthy()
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
  await screen.findByText('Office Android')
  fetcher.mockResolvedValue(new Response(null, { status: 403 }))
  fireEvent.click(screen.getByRole('button', { name: 'Muat ulang koneksi' }))
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Office Android')).toBeNull()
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
  await screen.findByText('Terputus')
  expect(screen.queryByText('Aman · Terhubung')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: /Koneksi PC Bridge/ }))
  await screen.findByText('Offline')
  expect(screen.queryByText('Terhubung')).toBeNull()
  view.unmount()

  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
  render(<InternalInventoryConnections />)
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Office Android')).toBeNull()
})

it('opens DeviceDetailSheet, validates & assigns a platform account slot, and unassigns via AlertDialog', async () => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {}
  }

  let platformSlots: DevicePlatformAccountSlotView[] = [
    {
      deviceId: 'device',
      deviceName: 'Office Android',
      deviceState: 'device',
      deviceLastSeenAt: row.devices[0].lastSeenAt,
      bridgeId,
      bridgeName: 'Office PC',
      bridgeRevoked: false,
      platform: 'tiktok',
      slotNumber: 1,
      accountId: 'acc-1',
      accountUsername: '@sliceoflivou',
      accountPersona: null,
      sessionStatus: 'verified',
      detectedHandle: '@sliceoflivou',
      statusMessage: 'Sesi aktif terverifikasi',
      verifiedAt: '2026-12-04T00:00:00.000Z',
      createdAt: '2026-12-04T00:00:00.000Z',
      updatedAt: '2026-12-04T00:00:00.000Z',
    },
  ]

  const platformAccounts = (): AssignablePlatformAccountView[] => [
    {
      accountId: 'acc-1',
      platform: 'tiktok',
      username: '@sliceoflivou',
      persona: null,
      deviceId: platformSlots.some((s) => s.accountId === 'acc-1') ? 'device' : null,
      deviceName: platformSlots.some((s) => s.accountId === 'acc-1') ? 'Office Android' : null,
      slotNumber: platformSlots.some((s) => s.accountId === 'acc-1') ? 1 : null,
      sessionStatus: platformSlots.some((s) => s.accountId === 'acc-1') ? 'verified' : null,
    },
    {
      accountId: 'acc-2',
      platform: 'tiktok',
      username: '@xyz',
      persona: null,
      deviceId: platformSlots.some((s) => s.accountId === 'acc-2') ? 'device' : null,
      deviceName: platformSlots.some((s) => s.accountId === 'acc-2') ? 'Office Android' : null,
      slotNumber: platformSlots.some((s) => s.accountId === 'acc-2') ? 2 : null,
      sessionStatus: platformSlots.some((s) => s.accountId === 'acc-2') ? 'unchecked' : null,
    },
  ]

  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
      const parsed = JSON.parse(String(init.body)) as {
        action: string
        accountId?: string
        slotNumber?: 1 | 2
      }
      if (parsed.action === 'assign_platform_account' && parsed.accountId === 'acc-2') {
        platformSlots = [
          ...platformSlots,
          {
            deviceId: 'device',
            deviceName: 'Office Android',
            deviceState: 'device',
            deviceLastSeenAt: row.devices[0].lastSeenAt,
            bridgeId,
            bridgeName: 'Office PC',
            bridgeRevoked: false,
            platform: 'tiktok',
            slotNumber: parsed.slotNumber ?? 2,
            accountId: 'acc-2',
            accountUsername: '@xyz',
            accountPersona: null,
            sessionStatus: 'unchecked',
            detectedHandle: null,
            statusMessage: null,
            verifiedAt: null,
            createdAt: '2026-12-04T00:00:00.000Z',
            updatedAt: '2026-12-04T00:00:00.000Z',
          },
        ]
        return Response.json({
          ok: true,
          deviceId: 'device',
          platform: 'tiktok',
          accountId: 'acc-2',
          slotNumber: 2,
          sessionStatus: 'unchecked',
          changed: true,
        })
      }
      if (parsed.action === 'unassign_platform_account' && parsed.accountId) {
        platformSlots = platformSlots.filter((s) => s.accountId !== parsed.accountId)
        return Response.json({ ok: true, removed: true, deviceId: 'device', platform: 'tiktok', slotNumber: 2 })
      }
    }
    if (url === '/api/internal-inventory/device-slots') {
      return Response.json({
        maxSlotsPerDevice: 2,
        slotsByDevice: {},
        identities: [],
        platformStatesByDevice: {},
        platformSlotsByDevice: { device: platformSlots },
        platformAccounts: platformAccounts(),
      })
    }
    return Response.json({ connections: [row] })
  })
  vi.stubGlobal('fetch', fetcher)

  render(<InternalInventoryConnections />)
  await screen.findByText('@sliceoflivou')
  expect(screen.getByText('Aman · Terhubung')).toBeTruthy()

  // Open DeviceDetailSheet by clicking the HP card.
  fireEvent.click(screen.getByRole('button', { name: 'Detail perangkat Office Android' }))
  const sheet = await screen.findByRole('dialog')

  // Validate required selection when submitting empty TikTok Slot 2.
  const saveBtn = within(sheet).getByRole('button', { name: 'Simpan TikTok Slot 2' })
  expect(saveBtn.hasAttribute('disabled')).toBe(false)
  fireEvent.click(saveBtn)
  expect(await within(sheet).findByText('Pilih akun TikTok untuk Slot 2 terlebih dahulu.')).toBeTruthy()

  // Select @xyz in TikTok Slot 2 and submit.
  fireEvent.click(within(sheet).getByRole('combobox', { name: 'Pilih akun TikTok Slot 2' }))
  fireEvent.click(await screen.findByRole('option', { name: /@xyz/ }))
  fireEvent.click(saveBtn)

  await within(sheet).findByText('@xyz')

  // Unassign @xyz via AlertDialog.
  fireEvent.click(within(sheet).getByRole('button', { name: 'Lepas @xyz (TikTok) dari Office Android' }))
  const alertDialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(alertDialog).getByRole('button', { name: 'Lepas akun' }))

  await waitFor(() =>
    expect(
      within(sheet).queryByRole('button', { name: 'Lepas @xyz (TikTok) dari Office Android' }),
    ).toBeNull(),
  )
  expect(within(sheet).getByRole('button', { name: 'Simpan TikTok Slot 2' })).toBeTruthy()
})
