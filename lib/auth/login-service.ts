import 'server-only'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creatorPortalProfiles, teamMembers } from '@/db/schema'
import { authenticateStaff } from '@/lib/api-team'
import { createSessionToken, SESSION_TTL_MS } from '@/lib/dashboard-auth'
import { createCreatorPortalToken, CREATOR_PORTAL_TTL_MS } from '@/lib/creator-portal-session'
import { normalizeUsername } from '@/lib/staff-auth'
import { authenticateCreatorPortal } from '@/lib/creator-portal-auth'
import { hasPrincipalEnrollment, loginEnrolledPrincipal, findLoginEnrollment, normalizeLoginIdentifier } from './runtime'
import { AuthProviderError } from './supabase-client'
import type { AuthRealm } from './provider'

type LoginResult = { status: 'authenticated'; token: string; expiresAt: string }
  | { status: 'invalid_credentials' } | { status: 'unavailable' }

async function enrolled(db: DbConnection, realm: AuthRealm, identifier: string, password: string, principalId?: string): Promise<LoginResult | null> {
  if (!(await findLoginEnrollment(db, realm, identifier)).length && !(principalId && await hasPrincipalEnrollment(db, realm, principalId))) return null
  try {
    const session = await loginEnrolledPrincipal(db, realm, identifier, password)
    return { status: 'authenticated', ...session }
  } catch (error) {
    return { status: error instanceof AuthProviderError && error.kind === 'invalid_credentials' ? 'invalid_credentials' : 'unavailable' }
  }
}

export async function loginStaff(db: DbConnection, rawUsername: string, password: string): Promise<LoginResult> {
  const identifier = normalizeLoginIdentifier(rawUsername)
  if (!identifier || identifier.length > (identifier.includes('@') ? 320 : 100) || !password || password.length > 1024) return { status: 'invalid_credentials' }
  if (identifier.includes('@')) {
    try { return (await enrolled(db, 'staff', identifier, password)) ?? { status: 'invalid_credentials' } }
    catch { return { status: 'unavailable' } }
  }
  const username = normalizeUsername(identifier)
  try {
    const [local] = await db.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.username, username)).limit(1)
    const migrated = await enrolled(db, 'staff', username, password, local?.id)
    if (migrated) return migrated
    const member = await authenticateStaff(db, username, password)
    if (!member) return { status: 'invalid_credentials' }
    return { status: 'authenticated', token: createSessionToken(member.id), expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() }
  } catch { return { status: 'unavailable' } }
}

export async function loginCreator(db: DbConnection, rawUsername: string, password: string): Promise<LoginResult> {
  const identifier = normalizeLoginIdentifier(rawUsername)
  if (!identifier || identifier.length > (identifier.includes('@') ? 320 : 100) || !password || password.length > 1024) return { status: 'invalid_credentials' }
  if (identifier.includes('@')) {
    try { return (await enrolled(db, 'creator', identifier, password)) ?? { status: 'invalid_credentials' } }
    catch { return { status: 'unavailable' } }
  }
  const username = normalizeUsername(identifier)
  try {
    const [local] = await db.select({ id: creatorPortalProfiles.id }).from(creatorPortalProfiles).where(eq(creatorPortalProfiles.username, username)).limit(1)
    const migrated = await enrolled(db, 'creator', username, password, local?.id)
    if (migrated) return migrated
    const member = await authenticateCreatorPortal(db, username, password)
    if (!member) return { status: 'invalid_credentials' }
    return { status: 'authenticated', token: createCreatorPortalToken(member.id, member.sessionVersion), expiresAt: new Date(Date.now() + CREATOR_PORTAL_TTL_MS).toISOString() }
  } catch { return { status: 'unavailable' } }
}
