/** Canonical ISO-8601 sentinel for never-expiring OAuth delegations until manually revoked. */
export const AGENT_NEVER_EXPIRES_AT = '9999-12-31T23:59:59.000Z'

const DAY_MS = 24 * 60 * 60_000

export const AGENT_DEFAULT_TTL_MS = 30 * DAY_MS
export const AGENT_MAX_BOUNDED_TTL_MS = 90 * DAY_MS

export const AGENT_SESSION_DURATIONS = [
  { value: '24h', durationMs: 1 * DAY_MS, label: '24 jam' },
  { value: '7d', durationMs: 7 * DAY_MS, label: '1 minggu' },
  { value: '14d', durationMs: 14 * DAY_MS, label: '2 minggu' },
  { value: '30d', durationMs: 30 * DAY_MS, label: '30 hari' },
  { value: '90d', durationMs: 90 * DAY_MS, label: '90 hari' },
  { value: 'never', durationMs: null, label: 'Tidak kedaluwarsa (sampai dicabut)' },
] as const

export type AgentSessionDurationValue = (typeof AGENT_SESSION_DURATIONS)[number]['value']

export const DEFAULT_AGENT_SESSION_DURATION: AgentSessionDurationValue = '30d'

export function isAgentSessionDurationValue(value: string): value is AgentSessionDurationValue {
  return AGENT_SESSION_DURATIONS.some((option) => option.value === value)
}

export function resolveAgentDurationExpiresAt(
  value: AgentSessionDurationValue,
  now = Date.now(),
): string {
  const option =
    AGENT_SESSION_DURATIONS.find((item) => item.value === value) ?? AGENT_SESSION_DURATIONS[3]
  return option.durationMs === null
    ? AGENT_NEVER_EXPIRES_AT
    : new Date(now + option.durationMs).toISOString()
}

export function isNeverExpiringAgentTimestamp(value: string | null | undefined): boolean {
  if (!value) return false
  if (value === AGENT_NEVER_EXPIRES_AT) return true
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) && parsed >= Date.UTC(9999, 0, 1)
}

/**
 * Accepts either the explicit never-expiring sentinel (`AGENT_NEVER_EXPIRES_AT`)
 * or a bounded future timestamp within `(now, now + maxBoundedTtlMs]`.
 * Arbitrary out-of-range timestamps remain rejected.
 */
export function isValidAgentDelegationExpiry(
  expiresAt: string,
  now: number,
  maxBoundedTtlMs: number,
): boolean {
  if (expiresAt === AGENT_NEVER_EXPIRES_AT) return true
  const expiryMs = Date.parse(expiresAt)
  return Number.isFinite(expiryMs) && expiryMs > now && expiryMs <= now + maxBoundedTtlMs
}
