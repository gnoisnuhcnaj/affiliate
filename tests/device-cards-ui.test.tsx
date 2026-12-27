// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
import type {
  AssignablePlatformAccountView,
  DevicePlatformAccountSlotView,
  DevicePlatformStateView,
} from '@/lib/device-slot-types'

vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: () => ({ user: { accountLevel: 'admin' } }),
}))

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

const bridgeId = 'b'.repeat(21)

describe('InternalInventoryConnections Wadah Grup & DeviceDetailSheet UI', () => {
  it('renders Wadah Grup Computer container with online/offline Mobile Phone cards, opens Sheet without battery %, assigns/unassigns Combo accounts, and queues manual check', async () => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {}
    }

    const liveIso = new Date().toISOString()
    const offlineIso = '2026-01-01T00:00:00.000Z'

    const connections = [
      {
        id: bridgeId,
        name: 'Kantor Galaxy',
        paired: true,
        pairingExpiresAt: null,
        lastSeenAt: liveIso,
        revokedAt: null,
        devices: [
          { id: 'dev-s22', name: 'S22 milik Abang', state: 'device', lastSeenAt: liveIso },
          { id: 'dev-a54', name: 'A54 Studio', state: 'device', lastSeenAt: liveIso },
          { id: 'dev-redmi', name: 'Redmi Cadangan', state: 'offline', lastSeenAt: offlineIso },
        ],
      },
    ]

    let s22Slots: DevicePlatformAccountSlotView[] = [
      {
        deviceId: 'dev-s22',
        deviceName: 'S22 milik Abang',
        deviceState: 'device',
        deviceLastSeenAt: liveIso,
        bridgeId,
        bridgeName: 'Kantor Galaxy',
        bridgeRevoked: false,
        platform: 'tiktok',
        slotNumber: 1,
        accountId: 'acc-tt-claryna',
        accountUsername: '@claryna.a',
        accountPersona: 'Claryna',
        sessionStatus: 'verified',
        detectedHandle: '@claryna.a',
        statusMessage: 'Sesi aktif terverifikasi',
        verifiedAt: liveIso,
        createdAt: liveIso,
        updatedAt: liveIso,
      },
    ]

    const s22States: DevicePlatformStateView[] = [
      {
        deviceId: 'dev-s22',
        platform: 'tiktok',
        appInstalled: true,
        loginState: 'logged_in',
        activeHandle: '@claryna.a',
        statusMessage: 'Aktif sebagai @claryna.a',
        checkedAt: liveIso,
        updatedAt: liveIso,
      },
      {
        deviceId: 'dev-s22',
        platform: 'facebook',
        appInstalled: true,
        loginState: 'logged_in',
        activeHandle: 'Pucitaw Taw',
        statusMessage: 'Aktif sebagai Pucitaw Taw',
        checkedAt: liveIso,
        updatedAt: liveIso,
      },
      {
        deviceId: 'dev-s22',
        platform: 'shopee',
        appInstalled: true,
        loginState: 'check_failed',
        activeHandle: null,
        statusMessage: 'Tombol tab profil berubah pasca update aplikasi',
        checkedAt: liveIso,
        updatedAt: liveIso,
      },
    ]

    const a54Slots: DevicePlatformAccountSlotView[] = [
      {
        deviceId: 'dev-a54',
        deviceName: 'A54 Studio',
        deviceState: 'device',
        deviceLastSeenAt: liveIso,
        bridgeId,
        bridgeName: 'Kantor Galaxy',
        bridgeRevoked: false,
        platform: 'tiktok',
        slotNumber: 1,
        accountId: 'acc-tt-a54',
        accountUsername: '@a54.creator',
        accountPersona: null,
        sessionStatus: 'logged_out',
        detectedHandle: null,
        statusMessage: 'TikTok meminta login ulang',
        verifiedAt: null,
        createdAt: liveIso,
        updatedAt: liveIso,
      },
    ]

    const makePlatformAccounts = (): AssignablePlatformAccountView[] => [
      {
        accountId: 'acc-tt-claryna',
        platform: 'tiktok',
        username: '@claryna.a',
        persona: 'Claryna',
        deviceId: s22Slots.some((s) => s.accountId === 'acc-tt-claryna') ? 'dev-s22' : null,
        deviceName: s22Slots.some((s) => s.accountId === 'acc-tt-claryna') ? 'S22 milik Abang' : null,
        slotNumber: s22Slots.some((s) => s.accountId === 'acc-tt-claryna') ? 1 : null,
        sessionStatus: 'verified',
      },
      {
        accountId: 'acc-fb-pucitaw',
        platform: 'facebook',
        username: 'Pucitaw Taw',
        persona: 'Pucitaw Taw',
        deviceId: s22Slots.some((s) => s.accountId === 'acc-fb-pucitaw') ? 'dev-s22' : null,
        deviceName: s22Slots.some((s) => s.accountId === 'acc-fb-pucitaw') ? 'S22 milik Abang' : null,
        slotNumber: s22Slots.some((s) => s.accountId === 'acc-fb-pucitaw') ? 1 : null,
        sessionStatus: s22Slots.some((s) => s.accountId === 'acc-fb-pucitaw') ? 'verified' : null,
      },
    ]

    const postActions: Array<Record<string, unknown>> = []

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        postActions.push(body)
        if (body.action === 'assign_platform_account' && body.accountId === 'acc-fb-pucitaw') {
          s22Slots = [
            ...s22Slots,
            {
              deviceId: 'dev-s22',
              deviceName: 'S22 milik Abang',
              deviceState: 'device',
              deviceLastSeenAt: liveIso,
              bridgeId,
              bridgeName: 'Kantor Galaxy',
              bridgeRevoked: false,
              platform: 'facebook',
              slotNumber: 1,
              accountId: 'acc-fb-pucitaw',
              accountUsername: 'Pucitaw Taw',
              accountPersona: 'Pucitaw Taw',
              sessionStatus: 'verified',
              detectedHandle: 'Pucitaw Taw',
              statusMessage: 'Cocok dengan sesi aktif di HP',
              verifiedAt: liveIso,
              createdAt: liveIso,
              updatedAt: liveIso,
            },
          ]
          return Response.json({
            ok: true,
            deviceId: 'dev-s22',
            platform: 'facebook',
            accountId: 'acc-fb-pucitaw',
            slotNumber: 1,
            sessionStatus: 'verified',
            changed: true,
          })
        }
        if (body.action === 'unassign_platform_account') {
          s22Slots = s22Slots.filter((s) => s.accountId !== body.accountId)
          return Response.json({ ok: true, removed: true })
        }
        if (body.action === 'queue_device_check') {
          return Response.json({
            ok: true,
            queuedDeviceIds: body.deviceId ? [body.deviceId] : ['dev-s22', 'dev-a54', 'dev-redmi'],
            queuedAt: liveIso,
          })
        }
      }
      if (url === '/api/internal-inventory/device-slots') {
        return Response.json({
          maxSlotsPerDevice: 2,
          slotsByDevice: {},
          identities: [],
          deviceHealthByDevice: {
            'dev-s22': {
              deviceId: 'dev-s22',
              batteryPercent: 84,
              freeStorageMb: 24_576,
              screenLocked: false,
              telemetryUpdatedAt: liveIso,
            },
          },
          platformStatesByDevice: { 'dev-s22': s22States },
          platformSlotsByDevice: { 'dev-s22': s22Slots, 'dev-a54': a54Slots },
          platformAccounts: makePlatformAccounts(),
          deviceCheckMetaByDevice: {
            'dev-s22': {
              deviceId: 'dev-s22',
              accountsCheckQueuedAt: null,
              accountsCheckedAt: liveIso,
            },
          },
        })
      }
      if (url === '/api/internal-inventory/mobile-flows') {
        return Response.json({ broken: [], proven: [{ deviceId: 'dev-s22', platform: 'tiktok' }], lastJobs: [] })
      }
      return Response.json({ connections })
    })
    vi.stubGlobal('fetch', fetcher)

    render(<InternalInventoryConnections />)

    // Wadah Grup Computer header & all 3 phones (including offline Redmi without any offline checkbox) are visible.
    await screen.findByText('Kantor Galaxy')
    expect(screen.queryByText(/Tampilkan HP offline/i)).toBeNull()
    expect(screen.getByText('S22 milik Abang')).toBeTruthy()
    expect(screen.getByText('A54 Studio')).toBeTruthy()
    expect(screen.getByText('Redmi Cadangan')).toBeTruthy()

    // Front card only claims Calibrated where uploading was proven, and Error on Shopee where check_failed occurred.
    expect(await screen.findAllByText('Calibrated')).toHaveLength(1)
    expect(screen.getAllByText('Belum siap').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Error').length).toBeGreaterThan(0)

    // Click S22 card -> opens Mobile Phone Sheet without battery percentage.
    fireEvent.click(screen.getByRole('button', { name: 'Detail perangkat S22 milik Abang' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('84%')).toBeNull()
    expect(within(dialog).getByText('24.0 GB')).toBeTruthy()
    expect(within(dialog).getByText('Siap (Terbuka)')).toBeTruthy()

    // Error platform in Kalibrasi shows Perlu kalibrasi + Agent-only calibration button (no manual calibration, no "Normal").
    expect(within(dialog).getByText('Perlu kalibrasi')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: /Kalibrasi via Agent/ })).toBeTruthy()
    expect(within(dialog).queryByText('Normal')).toBeNull()

    // Bind Facebook "Pucitaw Taw" into Combo 1 via the Combo 1 DropdownMenu picker.
    const fbCombo1Btn = within(dialog).getByRole('button', {
      name: 'Pilih akun Facebook untuk Combo 1',
    })
    fireEvent.pointerDown(fbCombo1Btn, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Pucitaw Taw/ }))
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'assign_platform_account',
        deviceId: 'dev-s22',
        accountId: 'acc-fb-pucitaw',
        slotNumber: 1,
      }),
    )

    // Unassign TikTok @claryna.a from Combo 1 via DropdownMenu -> AlertDialog confirmation.
    const ttCombo1Btn = within(dialog).getByRole('button', {
      name: 'Pilih akun TikTok untuk Combo 1',
    })
    fireEvent.pointerDown(ttCombo1Btn, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Lepas tautan akun' }))
    const alertDialog = await screen.findByRole('alertdialog')
    expect(within(alertDialog).getByText('Lepas akun dari Mobile Phone?')).toBeTruthy()
    fireEvent.click(within(alertDialog).getByRole('button', { name: 'Lepas akun' }))
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'unassign_platform_account',
        accountId: 'acc-tt-claryna',
      }),
    )

    // Queue manual check from Combo 1 "Cek Ulang" button inside Sheet.
    fireEvent.click(within(dialog).getByRole('button', { name: /Cek Ulang/ }))
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'queue_device_check',
        deviceId: 'dev-s22',
      }),
    )
  })

  it('offers setup for a new phone, not for one in use whose last check failed', async () => {
    const now = new Date().toISOString()
    const failed = [{ platform: 'tiktok', appInstalled: true, loginState: 'check_failed', activeHandle: null, checkedAt: now }]
    const slot: DevicePlatformAccountSlotView = {
      deviceId: 'dipakai', deviceName: 'dipakai', deviceState: 'device', deviceLastSeenAt: now, bridgeId, bridgeName: 'PC', bridgeRevoked: false,
      platform: 'tiktok', slotNumber: 1, accountId: 'a1', accountUsername: 'sliceoflivou', accountPersona: null,
      sessionStatus: 'error', detectedHandle: null, statusMessage: null, verifiedAt: null, createdAt: now, updatedAt: now,
    }
    const phone = (id: string) => ({ id, name: id, state: 'device', lastSeenAt: now })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/connections')) {
        return Response.json({ installerVersion: '1.0.0', connections: [{ id: bridgeId, name: 'PC', paired: true, pairingExpiresAt: null, lastSeenAt: now, revokedAt: null, devices: [phone('dipakai'), phone('baru')] }] })
      }
      if (url.includes('/device-slots')) {
        return Response.json({
          maxSlotsPerDevice: 2, slotsByDevice: {}, identities: [], platformAccounts: [], deviceHealthByDevice: {},
          platformSlotsByDevice: { dipakai: [slot] },
          platformStatesByDevice: { dipakai: failed, baru: failed },
          deviceCheckMetaByDevice: { dipakai: { deviceId: 'dipakai', accountsCheckedAt: now }, baru: { deviceId: 'baru', accountsCheckedAt: now } },
        })
      }
      return Response.json({})
    }))
    render(<InternalInventoryConnections />)
    expect(await screen.findByText('baru belum selesai disiapkan.')).toBeTruthy()
    expect(screen.queryByText('dipakai belum selesai disiapkan.')).toBeNull()
  })
})
