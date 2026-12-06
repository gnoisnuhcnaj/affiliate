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
vi.mock('@/components/native-agent-access', () => ({ NativeAgentAccess: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const bridgeId = 'b'.repeat(21)

describe('InternalInventoryConnections Card-per-HP & DeviceDetailSheet UI', () => {
  it('renders HP summary counters, Card-per-HP grid, opens technical Sheet Drawer, validates/assigns/unassigns platform slots, and queues manual check', async () => {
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
        name: 'pc kantor galaxy',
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
        bridgeName: 'pc kantor galaxy',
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
        appInstalled: false,
        loginState: 'app_missing',
        activeHandle: null,
        statusMessage: 'Aplikasi belum terpasang di HP',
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
        bridgeName: 'pc kantor galaxy',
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
              bridgeName: 'pc kantor galaxy',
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
      return Response.json({ connections })
    })
    vi.stubGlobal('fetch', fetcher)

    render(<InternalInventoryConnections />)

    // Top summary counters & 3 HP cards visible outside.
    await screen.findByText('Total 3 HP')
    expect(screen.getByText('1 Aman')).toBeTruthy()
    expect(screen.getByText('2 Perlu Perhatian')).toBeTruthy()
    expect(screen.getByText('S22 milik Abang')).toBeTruthy()
    expect(screen.getByText('A54 Studio')).toBeTruthy()
    expect(screen.getByText('Redmi Cadangan')).toBeTruthy()
    expect(screen.getByText('Aman · Terhubung')).toBeTruthy()
    expect(screen.getByText('Perlu Cek')).toBeTruthy()
    expect(screen.getByText('Terputus')).toBeTruthy()

    // PC bridge section is collapsed by default when HPs exist.
    expect(screen.queryByRole('button', { name: 'Aksi koneksi pc kantor galaxy' })).toBeNull()

    // Click S22 card -> opens DeviceDetailSheet Drawer.
    fireEvent.click(screen.getByRole('button', { name: 'Detail perangkat S22 milik Abang' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('84%')).toBeTruthy()
    expect(within(dialog).getByText('24.0 GB')).toBeTruthy()
    expect(within(dialog).getByText('Siap (Terbuka)')).toBeTruthy()

    // Empty slot validation: clicking "Simpan Slot" without selecting shows FieldError (never disabled).
    const tiktokSlot2Submit = within(dialog).getByRole('button', { name: 'Simpan TikTok Slot 2' })
    expect(tiktokSlot2Submit.hasAttribute('disabled')).toBe(false)
    fireEvent.click(tiktokSlot2Submit)
    expect(await within(dialog).findByText('Pilih akun TikTok untuk Slot 2 terlebih dahulu.')).toBeTruthy()

    // 1-click auto-link suggestion for detected Facebook "Pucitaw Taw".
    const autoLinkBtn = within(dialog).getByRole('button', { name: /Tautkan Pucitaw Taw/ })
    fireEvent.click(autoLinkBtn)
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'assign_platform_account',
        deviceId: 'dev-s22',
        accountId: 'acc-fb-pucitaw',
        slotNumber: 1,
      }),
    )

    // Unassign TikTok @claryna.a via AlertDialog (never window.confirm).
    const unassignBtn = await within(dialog).findByRole('button', {
      name: 'Lepas @claryna.a (TikTok) dari S22 milik Abang',
    })
    fireEvent.click(unassignBtn)
    const alertDialog = await screen.findByRole('alertdialog')
    expect(within(alertDialog).getByText('Lepas akun dari HP?')).toBeTruthy()
    fireEvent.click(within(alertDialog).getByRole('button', { name: 'Lepas akun' }))
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'unassign_platform_account',
        accountId: 'acc-tt-claryna',
      }),
    )

    // Queue manual check from inside Drawer.
    fireEvent.click(within(dialog).getByRole('button', { name: /Cek & Deteksi Akun di HP Ini/ }))
    await waitFor(() =>
      expect(postActions).toContainEqual({
        action: 'queue_device_check',
        deviceId: 'dev-s22',
      }),
    )
  })
})
