import 'server-only'
import { normalizeUsername } from '@/lib/staff-auth'

export type AuthRealm = 'staff' | 'creator'
export type AuthIdentityMapping = {
  realm: AuthRealm
  username: string
  principalId: string
  authUserId: string
  email: string
  active: boolean
  state: 'pending' | 'provisioned' | 'uncertain' | 'failed'
}

export type PasswordVerification =
  | { status: 'verified'; authUserId: string }
  | { status: 'invalid_credentials' }
  | { status: 'unavailable' }

export type PasswordAuthentication =
  | { status: 'authenticated'; principal: { realm: AuthRealm; principalId: string; authUserId: string } }
  | { status: 'invalid_credentials' }
  | { status: 'unavailable' }

type PasswordDependencies = {
  resolve: (realm: AuthRealm, username: string) => Promise<AuthIdentityMapping | null>
  verify: (email: string, password: string) => Promise<PasswordVerification>
}

/** Preparation seam only: no persistent mappings, session issuance, or legacy fallback. */
export function createPasswordAuthenticator({ resolve, verify }: PasswordDependencies) {
  return async (realm: AuthRealm, rawUsername: string, password: string): Promise<PasswordAuthentication> => {
    const username = normalizeUsername(rawUsername)
    if (!username || !password || (realm !== 'staff' && realm !== 'creator')) return { status: 'invalid_credentials' }
    try {
      const mapping = await resolve(realm, username)
      if (!mapping || !mapping.active || mapping.state !== 'provisioned' || mapping.realm !== realm ||
        mapping.username !== username || !mapping.principalId.trim() || !mapping.authUserId.trim() || !mapping.email.trim()) {
        return { status: 'invalid_credentials' }
      }
      const result = await verify(mapping.email, password)
      if (result.status !== 'verified') return result
      if (result.authUserId !== mapping.authUserId) return { status: 'invalid_credentials' }
      return { status: 'authenticated', principal: { realm, principalId: mapping.principalId, authUserId: mapping.authUserId } }
    } catch {
      return { status: 'unavailable' }
    }
  }
}
