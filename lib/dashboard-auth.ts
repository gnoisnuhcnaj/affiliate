import { createHmac, timingSafeEqual } from 'node:crypto'
import { PERSISTENT_SESSION_TTL_MS } from './auth/session-policy'
import { AUTH_CONFIGURATION_ERROR, sessionSecret } from './session-config'

/**
 * Dashboard authentication (ADR-0010): each staff logs in with their own
 * username/password; the session cookie carries the member id plus an
 * HMAC-signed expiry. Authorization (role) is NEVER in the token — it is
 * re-read from the DB on every mutation (requireRole).
 *
 * Secret resolution: SESSION_SECRET, falling back to DASHBOARD_PASSWORD so
 * existing deployed environments keep working before the operator rotates
 * envs. Both unset -> fail-open development only; production gates fail closed.
 */

export const SESSION_COOKIE = 'dash_session'
export const SESSION_TTL_MS = PERSISTENT_SESSION_TTL_MS

/** True when the dashboard is in lockdown mode (env configured). */
export function dashboardAuthEnabled(): boolean {
  return sessionSecret() !== null
}

function sign(payload: string): string {
  const secret = sessionSecret()
  if (!secret) throw new Error(AUTH_CONFIGURATION_ERROR)
  return createHmac('sha256', secret).update(payload).digest('hex')
}

/** Build the cookie value for a fresh session: "<memberId>.<expiresAtMs>.<hmac>". */
export function createSessionToken(memberId: string, now: Date = new Date()): string {
  const expiresAt = now.getTime() + SESSION_TTL_MS
  const payload = `${memberId}.${expiresAt}`
  return `${payload}.${sign(payload)}`
}

export interface SessionMember {
  memberId: string
  expiresAt: number
}

/**
 * Strictly parse the v2 token format. Legacy shared-password tokens
 * ("<expiresAtMs>.<hmac>", 2 parts) fail the 3-part check, which forces the
 * one-time re-login after deploying this change. Null on any problem:
 * wrong shape, bad expiry, or HMAC mismatch.
 */
export function parseSessionToken(token: string | undefined): SessionMember | null {
  if (!token || !sessionSecret()) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [memberId, expiresAtStr, mac] = parts
  if (!memberId || !/^\d+$/.test(expiresAtStr)) return null
  const expiresAt = Number(expiresAtStr)
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null

  const expectedMac = sign(`${memberId}.${expiresAt}`)
  const a = Buffer.from(mac)
  const b = Buffer.from(expectedMac)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return { memberId, expiresAt }
}

/** True when the cookie value is a valid, unexpired session for the current secret. */
export function verifySessionToken(token: string | undefined): boolean {
  return parseSessionToken(token) !== null
}

const DEV_WARN =
  '[auth] SESSION_SECRET belum diset — dashboard TERBUKA TANPA LOGIN. Set SESSION_SECRET di produksi dan buat admin pertama dengan: pnpm staff:create'

let warned = false

/** Loud one-time warning used wherever we fall open because env is missing. */
export function warnAuthDisabled(): void {
  if (warned || dashboardAuthEnabled()) return
  warned = true
  console.warn(`\n⚠️  ${DEV_WARN}\n`)
}
