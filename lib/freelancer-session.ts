import { createHmac, timingSafeEqual } from 'node:crypto'
import { AUTH_CONFIGURATION_ERROR, sessionSecret } from './session-config'

export const FREELANCER_COOKIE = 'freelance_session'
export const FREELANCER_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DOMAIN = 'freelancer:v1'
function sign(payload: string): string {
  const secret = sessionSecret()
  if (!secret) throw new Error(AUTH_CONFIGURATION_ERROR)
  return createHmac('sha256', secret).update(`${DOMAIN}:${payload}`).digest('hex')
}
/** Different format AND signing domain from staff tokens, independent of cookie name. */
export function createFreelancerToken(profileId: string, sessionVersion: number, now = new Date()): string {
  if (!/^[A-Za-z0-9_-]+$/.test(profileId) || !Number.isSafeInteger(sessionVersion) || sessionVersion < 1) throw new Error('Identitas sesi tidak valid')
  const payload = `freelance.${profileId}.${sessionVersion}.${now.getTime() + FREELANCER_TTL_MS}`
  return `${payload}.${sign(payload)}`
}
export function parseFreelancerToken(token: string | undefined): { profileId: string; sessionVersion: number; expiresAt: number } | null {
  if (!token || !sessionSecret()) return null
  const parts = token.split('.')
  if (parts.length !== 5) return null
  const [prefix, profileId, version, expiry, mac] = parts
  if (prefix !== 'freelance' || !/^[A-Za-z0-9_-]+$/.test(profileId) || !/^\d+$/.test(version) || !/^\d+$/.test(expiry)) return null
  const sessionVersion = Number(version), expiresAt = Number(expiry)
  if (!Number.isSafeInteger(sessionVersion) || sessionVersion < 1 || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null
  const expected = Buffer.from(sign(parts.slice(0, 4).join('.')))
  const actual = Buffer.from(mac)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  return { profileId, sessionVersion, expiresAt }
}
