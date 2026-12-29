export const MAX_ACCOUNTS_PER_DEVICE = 2
export const DEVICE_ONLINE_WINDOW_MS = 45_000
export const DEVICE_ACCOUNT_CHECK_STALE_MS = 24 * 60 * 60 * 1000

export const MOBILE_MCP_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'shopee'] as const
export type MobileMcpPlatform = (typeof MOBILE_MCP_PLATFORMS)[number]

export function isMobileMcpPlatform(platform: string): platform is MobileMcpPlatform {
  return (MOBILE_MCP_PLATFORMS as readonly string[]).includes(platform)
}

/** One phone and app that may upload photos and carousels by itself. */
export const photoPhoneKey = (deviceId: string, platform: string): string => `${deviceId}:${platform}`

export const DEVICE_PLATFORM_SESSION_STATUSES = [
  'unchecked',
  'verified',
  'logged_out',
  'mismatch',
  'app_missing',
  'error',
] as const
export type DevicePlatformSessionStatus = (typeof DEVICE_PLATFORM_SESSION_STATUSES)[number]

export function normalizeDevicePlatformSessionStatus(value: unknown): DevicePlatformSessionStatus {
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase()
    if ((DEVICE_PLATFORM_SESSION_STATUSES as readonly string[]).includes(trimmed)) {
      return trimmed as DevicePlatformSessionStatus
    }
  }
  return 'unchecked'
}

export const DEVICE_PLATFORM_LOGIN_STATES = [
  'unknown',
  'logged_in',
  'logged_out',
  'app_missing',
  'check_failed',
] as const
export type DevicePlatformLoginState = (typeof DEVICE_PLATFORM_LOGIN_STATES)[number]

export function normalizeDevicePlatformLoginState(value: unknown): DevicePlatformLoginState {
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase()
    if ((DEVICE_PLATFORM_LOGIN_STATES as readonly string[]).includes(trimmed)) {
      return trimmed as DevicePlatformLoginState
    }
  }
  return 'unknown'
}

export type DeviceAccountHealthLevel = 'safe' | 'attention' | 'offline' | 'unauthorized'

export type BrokenDeviceSessionCode =
  | 'device_logged_out'
  | 'device_app_missing'
  | 'device_account_mismatch'

export interface BrokenDeviceSlotIssue {
  code: BrokenDeviceSessionCode
  shortBadge: 'Sesi Logout' | 'App Kosong' | 'Salah Akun'
  message: string
}

export interface AccountDeviceHealthResolution {
  level: DeviceAccountHealthLevel
  label: string
  shortLabel: string
  variant: 'success-light' | 'warning-light' | 'destructive-light' | 'info-light'
  detail: string | null
}

export interface AccountDeviceSlotSummary {
  deviceId: string
  deviceName: string
  deviceState: string
  deviceLastSeenAt: string | null
  bridgeId: string
  bridgeName: string
  slotNumber: 1 | 2
  platform?: MobileMcpPlatform
  sessionStatus?: DevicePlatformSessionStatus
  detectedHandle?: string | null
  statusMessage?: string | null
  verifiedAt?: string | null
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

/**
 * Resolves the combined physical-connection + platform-session health of a bound account on a phone.
 */
export function resolveAccountDeviceHealth(
  slot: AccountDeviceSlotSummary,
  now = Date.now(),
): AccountDeviceHealthResolution {
  if (slot.deviceState === 'unauthorized') {
    return {
      level: 'unauthorized',
      label: 'Tidak Diizinkan',
      shortLabel: 'Izin USB',
      variant: 'destructive-light',
      detail: 'Izinkan USB Debugging di layar HP',
    }
  }
  if (!isDeviceSlotLive(slot, now)) {
    return {
      level: 'offline',
      label: 'Terputus (HP Offline)',
      shortLabel: 'Terputus',
      variant: 'warning-light',
      detail: 'HP sedang tidak terhubung ke PC atau USB terlepas',
    }
  }

  const sessionStatus = normalizeDevicePlatformSessionStatus(slot.sessionStatus)
  switch (sessionStatus) {
    case 'verified':
      return {
        level: 'safe',
        label: 'Aman · Terhubung',
        shortLabel: 'Aman',
        variant: 'success-light',
        detail: slot.statusMessage ?? null,
      }
    case 'logged_out':
      return {
        level: 'attention',
        label: 'Sesi Logout',
        shortLabel: 'Sesi Logout',
        variant: 'destructive-light',
        detail: slot.statusMessage ?? 'Aplikasi keluar sesi — login ulang di HP',
      }
    case 'mismatch':
      return {
        level: 'attention',
        label: 'Salah Akun',
        shortLabel: 'Salah Akun',
        variant: 'warning-light',
        detail:
          slot.statusMessage ??
          (slot.detectedHandle
            ? `Terdeteksi ${slot.detectedHandle} aktif di HP`
            : 'Akun aktif di HP berbeda dari slot terdaftar'),
      }
    case 'app_missing':
      return {
        level: 'attention',
        label: 'Aplikasi Belum Ada',
        shortLabel: 'App Kosong',
        variant: 'destructive-light',
        detail: slot.statusMessage ?? 'Aplikasi belum terpasang di HP',
      }
    case 'error':
      return {
        level: 'attention',
        label: 'Perlu Cek Ulang',
        shortLabel: 'Perlu Cek',
        variant: 'warning-light',
        detail: slot.statusMessage ?? 'Pengecekan akun terakhir gagal',
      }
    case 'unchecked':
    default:
      return {
        level: 'attention',
        label: 'Terhubung · Belum Dicek',
        shortLabel: 'Belum Dicek',
        variant: 'info-light',
        detail: slot.statusMessage ?? 'Jalankan Cek Akun untuk memverifikasi sesi login',
      }
  }
}

function formatBrokenPlatformLabel(platformLabel?: string): string {
  const trimmed = platformLabel?.trim()
  if (!trimmed) return 'aplikasi'
  const lower = trimmed.toLowerCase()
  if (lower === 'tiktok') return 'TikTok'
  if (lower === 'shopee') return 'Shopee'
  if (lower === 'instagram') return 'Instagram'
  if (lower === 'facebook') return 'Facebook'
  return trimmed
}

/**
 * Returns a blocking pre-flight issue ONLY when a bound phone slot is confirmed broken
 * (`logged_out`, `app_missing`, or `mismatch`). Never blocks `verified`, `unchecked`,
 * `error` (transient check failure), or legacy slots without `sessionStatus`.
 */
export function getBrokenDeviceSlotIssue(
  slot:
    | Pick<AccountDeviceSlotSummary, 'deviceName' | 'slotNumber' | 'sessionStatus' | 'detectedHandle'>
    | null
    | undefined,
  platformLabel?: string,
): BrokenDeviceSlotIssue | null {
  if (!slot || !slot.sessionStatus) return null
  const label = formatBrokenPlatformLabel(platformLabel)
  if (slot.sessionStatus === 'logged_out') {
    return {
      code: 'device_logged_out',
      shortBadge: 'Sesi Logout',
      message: `Sesi ${label} di ${slot.deviceName} sedang logout — login ulang di HP terlebih dahulu`,
    }
  }
  if (slot.sessionStatus === 'app_missing') {
    return {
      code: 'device_app_missing',
      shortBadge: 'App Kosong',
      message: `Aplikasi ${label} belum terpasang di ${slot.deviceName} — pasang aplikasi di HP terlebih dahulu`,
    }
  }
  if (slot.sessionStatus === 'mismatch') {
    return {
      code: 'device_account_mismatch',
      shortBadge: 'Salah Akun',
      message: `Akun ${label} aktif di ${slot.deviceName} berbeda${slot.detectedHandle ? ` (terdeteksi ${slot.detectedHandle})` : ''} — sesuaikan akun di HP terlebih dahulu`,
    }
  }
  return null
}

function normalizeHandleComparisonText(value: string): string {
  return value.trim().replace(/^@+/, '').replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Checks whether a profile handle/display name detected on a phone (e.g. `@claryna.a`, `Pucitaw Taw`)
 * matches a registered account row's username or persona.
 */
export function doesDetectedHandleMatchAccount(
  detectedHandle: string | null | undefined,
  account: { username: string; persona?: string | null },
): boolean {
  if (!detectedHandle) return false
  const detectedNorm = normalizeHandleComparisonText(detectedHandle)
  if (!detectedNorm) return false
  const detectedNoSpace = detectedNorm.replace(/\s+/g, '')

  const candidates = [account.username, account.persona ?? '']
    .map((candidate) => normalizeHandleComparisonText(candidate))
    .filter((candidate) => candidate.length > 0)

  for (const candidate of candidates) {
    if (detectedNorm === candidate) return true
    const candidateNoSpace = candidate.replace(/\s+/g, '')
    if (detectedNoSpace.length >= 3 && detectedNoSpace === candidateNoSpace) return true
  }

  return false
}

/**
 * Multi-key lookup for `getAccountDeviceSlotMap` results.
 * Priority: exact account ID -> platform + normalized username -> legacy normalized username.
 */
export function lookupDeviceSlot(
  slotMap:
    | ReadonlyMap<string, AccountDeviceSlotSummary>
    | Record<string, AccountDeviceSlotSummary>
    | null
    | undefined,
  account: { id?: string | null; platform?: string | null; username?: string | null },
): AccountDeviceSlotSummary | null {
  if (!slotMap) return null
  const isMap = (
    value: ReadonlyMap<string, AccountDeviceSlotSummary> | Record<string, AccountDeviceSlotSummary>,
  ): value is ReadonlyMap<string, AccountDeviceSlotSummary> =>
    typeof (value as ReadonlyMap<string, AccountDeviceSlotSummary>).get === 'function'
  const get = (key: string): AccountDeviceSlotSummary | undefined =>
    isMap(slotMap) ? slotMap.get(key) : slotMap[key]

  const accountId = account.id?.trim()
  if (accountId) {
    const byId = get(`id:${accountId}`)
    if (byId) return byId
  }

  const normalizedUsername = account.username?.trim().replace(/^@+/, '').toLowerCase() ?? ''
  const normalizedPlatform = account.platform?.trim().toLowerCase() ?? ''
  if (normalizedPlatform && normalizedUsername) {
    const byPlatform = get(`platform:${normalizedPlatform}:${normalizedUsername}`)
    if (byPlatform) return byPlatform
  }

  if (normalizedUsername) {
    const legacy = get(`legacy:${normalizedUsername}`)
    if (legacy) return legacy
    const bare = get(normalizedUsername)
    if (bare && (!normalizedPlatform || !bare.platform || bare.platform === normalizedPlatform)) {
      return bare
    }
  }

  return null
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

export interface DevicePlatformStateView {
  deviceId: string
  platform: MobileMcpPlatform
  appInstalled: boolean | null
  loginState: DevicePlatformLoginState
  activeHandle: string | null
  statusMessage: string | null
  checkedAt: string | null
  updatedAt: string
}

export interface DevicePlatformAccountSlotView {
  deviceId: string
  deviceName: string
  deviceState: string
  deviceLastSeenAt: string | null
  bridgeId: string
  bridgeName: string
  bridgeRevoked: boolean
  platform: MobileMcpPlatform
  slotNumber: 1 | 2
  accountId: string
  accountUsername: string
  accountPersona: string | null
  sessionStatus: DevicePlatformSessionStatus
  detectedHandle: string | null
  statusMessage: string | null
  verifiedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AssignablePlatformAccountView {
  accountId: string
  platform: MobileMcpPlatform
  username: string
  persona: string | null
  deviceId: string | null
  deviceName: string | null
  slotNumber: 1 | 2 | null
  sessionStatus: DevicePlatformSessionStatus | null
}

export interface DeviceCheckMetaView {
  deviceId: string
  accountsCheckQueuedAt: string | null
  accountsCheckedAt: string | null
}

export interface WorkspaceDeviceAccountSlotsResponse {
  maxSlotsPerDevice: number
  slotsByDevice: Record<string, DeviceAccountSlotView[]>
  identities: AccountIdentityDeviceView[]
  deviceHealthByDevice?: Record<string, DeviceHealthTelemetryView>
  platformStatesByDevice?: Record<string, DevicePlatformStateView[]>
  platformSlotsByDevice?: Record<string, DevicePlatformAccountSlotView[]>
  platformAccounts?: AssignablePlatformAccountView[]
  deviceCheckMetaByDevice?: Record<string, DeviceCheckMetaView>
}
