import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Dashboard authentication: a single shared password from the
 * DASHBOARD_PASSWORD env var unlocks an HMAC-signed session cookie.
 *
 * - DASHBOARD_PASSWORD set  -> pages and dashboard APIs are locked down.
 * - DASHBOARD_PASSWORD unset-> everything stays open with a loud startup
 *   warning (local dev convenience); production MUST set it.
 */

export const SESSION_COOKIE = 'dash_session'
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

function secret(): string | null {
  const password = process.env.DASHBOARD_PASSWORD
  return password && password.length > 0 ? password : null
}

/** True when the dashboard is in lockdown mode (env configured). */
export function dashboardAuthEnabled(): boolean {
  return secret() !== null
}

function sign(payload: string): string {
  return createHmac('sha256', secret() ?? '').update(payload).digest('hex')
}

/** Build the cookie value for a fresh session: "<expiresAtMs>.<hmac>". */
export function createSessionToken(now: Date = new Date()): string {
  const expiresAt = now.getTime() + SESSION_TTL_MS
  const payload = String(expiresAt)
  return `${payload}.${sign(payload)}`
}

/** Constant-time check of the submitted password against DASHBOARD_PASSWORD. */
export function verifyPassword(input: string): boolean {
  const expected = secret()
  if (!expected) return false
  const a = Buffer.from(input)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * True when the cookie value is a valid, unexpired session for the current
 * secret. Also true always when auth is disabled (fail-open mode).
 */
export function verifySessionToken(token: string | undefined): boolean {
  if (!dashboardAuthEnabled()) return true
  if (!token) return false
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return false
  const payload = token.slice(0, dot)
  const mac = token.slice(dot + 1)
  const expectedMac = sign(payload)
  const a = Buffer.from(mac)
  const b = Buffer.from(expectedMac)
  if (a.length !== b.length) return false
  if (!timingSafeEqual(a, b)) return false
  const expiresAt = Number(payload)
  return Number.isFinite(expiresAt) && expiresAt > Date.now()
}

const DEV_WARN = '[auth] DASHBOARD_PASSWORD belum diset — dashboard TERBUKA TANPA LOGIN. Set env ini di produksi!'

let warned = false

/** Loud one-time warning used wherever we fall open because env is missing. */
export function warnAuthDisabled(): void {
  if (warned || dashboardAuthEnabled()) return
  warned = true
  console.warn(`\n⚠️  ${DEV_WARN}\n`)
}
