export const MAX_ACCOUNTS_PER_DEVICE = 2
export const DEVICE_ONLINE_WINDOW_MS = 45_000

export const MOBILE_MCP_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'shopee'] as const
export type MobileMcpPlatform = (typeof MOBILE_MCP_PLATFORMS)[number]

export function isMobileMcpPlatform(platform: string): platform is MobileMcpPlatform {
  return (MOBILE_MCP_PLATFORMS as readonly string[]).includes(platform)
}

export interface AccountDeviceSlotSummary {
  deviceId: string
  deviceName: string
  deviceState: string
  deviceLastSeenAt: string | null
  bridgeId: string
  bridgeName: string
  slotNumber: 1 | 2
}

export function isDeviceSlotLive(
  slot: Pick<AccountDeviceSlotSummary, 'deviceState' | 'deviceLastSeenAt'> | null | undefined,
  now = Date.now(),
): boolean {
  if (!slot || slot.deviceState !== 'device' || !slot.deviceLastSeenAt) return false
  const seenMs = Date.parse(slot.deviceLastSeenAt)
  if (!Number.isFinite(seenMs)) return false
  const delta = now - seenMs
  return delta >= -5_000 && delta < DEVICE_ONLINE_WINDOW_MS
}

export function deviceSlotStatusBadge(
  slot: Pick<AccountDeviceSlotSummary, 'deviceState' | 'deviceLastSeenAt'>,
  now = Date.now(),
): {
  label: 'Terhubung' | 'Tidak diizinkan' | 'Offline'
  variant: 'success-light' | 'destructive-light' | 'warning-light'
} {
  if (slot.deviceState === 'unauthorized') {
    return { label: 'Tidak diizinkan', variant: 'destructive-light' }
  }
  if (isDeviceSlotLive(slot, now)) {
    return { label: 'Terhubung', variant: 'success-light' }
  }
  return { label: 'Offline', variant: 'warning-light' }
}

export interface DeviceAccountSlotView {
  deviceId: string
  deviceName: string
  deviceState: string
  deviceLastSeenAt: string | null
  bridgeId: string
  bridgeName: string
  bridgeRevoked: boolean
  identityUsername: string
  slotNumber: 1 | 2
  platforms: string[]
  accountIds: string[]
  createdAt: string
  updatedAt: string
}

export interface AccountIdentityDeviceView {
  identityUsername: string
  platforms: string[]
  accountIds: string[]
  deviceId: string | null
  deviceName: string | null
  deviceState: string | null
  deviceLastSeenAt: string | null
  bridgeName: string | null
  bridgeRevoked: boolean
  slotNumber: 1 | 2 | null
}

export interface DeviceHealthTelemetryView {
  deviceId: string
  batteryPercent: number | null
  freeStorageMb: number | null
  screenLocked: boolean | null
  telemetryUpdatedAt: string | null
}

export interface WorkspaceDeviceAccountSlotsResponse {
  maxSlotsPerDevice: number
  slotsByDevice: Record<string, DeviceAccountSlotView[]>
  identities: AccountIdentityDeviceView[]
  deviceHealthByDevice?: Record<string, DeviceHealthTelemetryView>
}
