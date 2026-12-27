// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
import type {
  AssignablePlatformAccountView,
  DevicePlatformAccountSlotView,
} from '@/lib/device-slot-types'

vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { accountLevel: 'admin' } }) }))

// happy-dom cancels native Web Animations with rejected promises on cleanup.
vi.mock('motion/react', async (original) => {
  const React = await import('react')
  const actual = await original<typeof import('motion/react')>()
  const cache = new Map<
    string,
    React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>
  >()
  const motion = new Proxy(
    {},
    {
      get: (_target, tag: string) => {
        if (!cache.has(tag)) {
          cache.set(
            tag,
            React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
              const clean = Object.fromEntries(
                Object.entries(props).filter(
                  ([key]) =>
                    ![
                      'initial',
                      'animate',
                      'exit',
                      'transition',
                      'layout',
                      'layoutRoot',
                      'layoutId',
                      'layoutScroll',
                      'variants',
                      'custom',
                      'whileHover',
                      'whileTap',
                      'onAnimationComplete',
                    ].includes(key),
                ),
              )
              return React.createElement(tag, { ...clean, ref })
            }),
          )
        }
        return cache.get(tag)
      },
    },
  )
  return {
    ...actual,
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotion: () => true,
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const bridgeId = 'a'.repeat(21)
const row = {
  id: bridgeId,
  name: 'Kantor Utama',
  paired: true,
  pairingExpiresAt: null,
  lastSeenAt: new Date().toISOString(),
  revokedAt: null,
  devices: [{ id: 'device', name: 'Office Android', state: 'device', lastSeenAt: new Date().toISOString() }],
}

it('still offers a pairing file to apps from before the browser link, validates empty name on click, and sends only the entered name', async () => {
  const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    Response.json(
      init?.method === 'POST'
        ? { pairing: { origin: 'https://example.test', bridgeId, code: `wpair_${'b'.repeat(32)}` }, expiresAt: '2099-01-01T00:00:00Z' }
        : { connections: [], installerVersion: '0.1.2' },
    ),
  )
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Belum ada Computer yang terhubung.')

  // The guide comes first; the file is only for older apps.
  fireEvent.click(screen.getByRole('button', { name: '+ Tambah PC / HP' }))
  expect((await screen.findByRole('link', { name: 'Unduh untuk Windows' })).getAttribute('href')).toBe('/api/internal-inventory/connections?download=windows')
  fireEvent.click(screen.getByRole('button', { name: 'Aplikasi versi lama? Pakai berkas pairing' }))
  expect(await screen.findByText('Unduh Installer Windows (.exe)')).toBeTruthy()

  const create = await screen.findByRole('button', { name: 'Buat & Salin Kode Pairing' })
  expect(create.hasAttribute('disabled')).toBe(false)
  fireEvent.click(create)
  expect(screen.getByText('Isi nama Computer, maksimal 100 karakter.')).toBeTruthy()
  expect(fetcher.mock.calls.every(([, init]) => !init?.method)).toBe(true)

  fireEvent.change(screen.getByLabelText('Nama Computer'), { target: { value: 'Kantor Utama' } })
  fireEvent.click(create)
  await screen.findByRole('button', { name: 'Unduh Berkas Pairing (.json)' })
  expect(fetcher).toHaveBeenCalledWith(
    '/api/internal-inventory/connections',
    expect.objectContaining({ body: JSON.stringify({ action: 'create', name: 'Kantor Utama' }) }),
  )
})

it('distinguishes an unavailable workspace (503) from an empty or offline device list', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
  render(<InternalInventoryConnections />)
  await screen.findByText('Koneksi perangkat belum tersedia untuk workspace ini.')
  expect(screen.queryByRole('button', { name: '+ Tambah PC / HP' })).toBeNull()
  expect(screen.queryByText('Belum ada Computer yang terhubung.')).toBeNull()
})

it('offers a phone that was disconnected here as soon as it is plugged in again', async () => {
  let hiddenDeviceIds = ['device', 'unplugged']
  const posts: unknown[] = []
  const devices = [...row.devices, { id: 'unplugged', name: 'Laci Android', state: 'offline', lastSeenAt: row.lastSeenAt }]
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== '/api/internal-inventory/preferences') return Response.json({ connections: [{ ...row, devices }] })
    if (init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)))
      hiddenDeviceIds = ['unplugged']
    }
    return Response.json({ prefs: { computerAliases: {}, deviceAliases: {}, hiddenDeviceIds, connectorOptions: {} } })
  }))
  render(<InternalInventoryConnections />)

  expect(await screen.findByText('Office Android tercolok lagi, tetapi pernah Anda putuskan.')).toBeTruthy()
  expect(screen.queryByText(/Laci Android/)).toBeNull()
  expect(screen.queryByLabelText('Detail perangkat Office Android')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Pakai lagi' }))
  expect(await screen.findByLabelText('Detail perangkat Office Android')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Pakai lagi' })).toBeNull()
  expect(posts).toEqual([{ action: 'hide_device', deviceId: 'device', hidden: false }])
})

it('revokes via Computer Sheet -> Putuskan -> AlertDialog confirmation and refetches status after success', async () => {
  let revoked = false
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/internal-inventory/connections' && init?.method === 'POST') {
      revoked = true
      return Response.json({ revoked: true })
    }
    return Response.json({ connections: [{ ...row, revokedAt: revoked ? new Date().toISOString() : null }] })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Office Android')

  // Open Computer Sheet -> click Putuskan -> cancel in AlertDialog.
  fireEvent.click(screen.getByRole('button', { name: 'Pengaturan Computer Kantor Utama' }))
  const sheet = await screen.findByRole('dialog')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Putuskan' }))

  const dialog1 = await screen.findByRole('alertdialog')
  expect(within(dialog1).getByText('Cabut koneksi Kantor Utama?')).toBeTruthy()
  fireEvent.click(within(dialog1).getByRole('button', { name: 'Batal' }))
  expect(revoked).toBe(false)
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

  // Click Putuskan again -> confirm Cabut koneksi.
  fireEvent.click(within(sheet).getByRole('button', { name: 'Putuskan' }))
  const dialog2 = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog2).getByRole('button', { name: 'Cabut koneksi' }))

  await screen.findByText('Belum ada Computer yang terhubung.')
  expect(fetcher).toHaveBeenCalledWith(
    '/api/internal-inventory/connections',
    expect.objectContaining({ body: JSON.stringify({ action: 'revoke', bridgeId }) }),
  )
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

it('hides previously loaded status when a later refresh is denied', async () => {
  let denied = false
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
      return Response.json({ ok: true, queuedDeviceIds: ['device'] })
    }
    if (denied && url === '/api/internal-inventory/connections') {
      return new Response(null, { status: 403 })
    }
    return Response.json({ connections: [row] })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Office Android')
  denied = true
  fireEvent.click(screen.getByRole('button', { name: 'Periksa Koneksi' }))
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Office Android')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Pengaturan Computer Kantor Utama' })).toBeNull()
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
  const notConnectedItems = await screen.findAllByText('Not connected')
  expect(notConnectedItems.length).toBeGreaterThanOrEqual(2)
  expect(screen.queryByText('Connected')).toBeNull()
  view.unmount()

  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
  render(<InternalInventoryConnections />)
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Office Android')).toBeNull()
})

it('opens DeviceDetailSheet, assigns a Combo 2 platform account via DropdownMenu, and unassigns via AlertDialog', async () => {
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
      bridgeName: 'Kantor Utama',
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
            bridgeName: 'Kantor Utama',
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

  // Open DeviceDetailSheet by clicking the Mobile Phone card.
  fireEvent.click(screen.getByRole('button', { name: 'Detail perangkat Office Android' }))
  const sheet = await screen.findByRole('dialog')

  // Select @xyz in TikTok Combo 2 via DropdownMenu.
  const combo2Btn = within(sheet).getByRole('button', {
    name: 'Pilih akun TikTok untuk Combo 2',
  })
  fireEvent.pointerDown(combo2Btn, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: /@xyz/ }))

  await within(sheet).findByText('@xyz')

  // Unassign @xyz via DropdownMenu -> AlertDialog.
  fireEvent.pointerDown(combo2Btn, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Lepas tautan akun' }))
  const alertDialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(alertDialog).getByRole('button', { name: 'Lepas akun' }))

  await waitFor(() => expect(within(sheet).queryByText('@xyz')).toBeNull())
})
