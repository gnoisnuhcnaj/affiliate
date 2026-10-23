import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { isValidAccountPassword } from './auth/password-policy'

/**
 * Staff credential hashing (ADR-0010): scrypt with random salt, stored inline
 * as `scrypt$N$r$p$<saltHex>$<hashHex>` — parameters embedded so they can be
 * tuned later without breaking verification. One-way: the plaintext is never
 * recoverable (contrast lib/crypto.ts, which is reversible for the account
 * registry on purpose).
 */

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LENGTH = 64
const FORMAT_PREFIX = 'scrypt'

/** Lowercased login handle: 3-20 chars, [a-z0-9._-]. Input must be pre-normalized. */
export function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,20}$/.test(username)
}

/** Shared creation/reset policy; hash verification does not enforce new-password length. */
export function isValidPassword(password: string): boolean {
  return isValidAccountPassword(password)
}

/** Trim + lowercase; the canonical form stored in `team_members.username`. */
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase()
}

/** Hash a plaintext password into the versioned storage format. */
export function hashPassword(plain: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(plain, salt, KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
  return [FORMAT_PREFIX, SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('hex'), hash.toString('hex')].join('$')
}

/**
 * Verify a plaintext against a stored hash. Any malformed stored value
 * (wrong prefix, wrong field count, non-numeric params) returns false
 * instead of throwing so a corrupted row can never 500 the login route.
 */
export function verifyPasswordHash(plain: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== FORMAT_PREFIX) return false
  const [prefix, nStr, rStr, pStr, saltHex, hashHex] = parts
  if (prefix !== FORMAT_PREFIX) return false
  const N = Number(nStr)
  const r = Number(rStr)
  const p = Number(pStr)
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false
  const salt = Buffer.from(saltHex, 'hex')
  const expected = Buffer.from(hashHex, 'hex')
  if (salt.length === 0 || expected.length === 0) return false
  const actual = scryptSync(plain, salt, expected.length, { N, r, p })
  return timingSafeEqual(actual, expected)
}
