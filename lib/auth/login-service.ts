import 'server-only'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { freelancerProfiles, teamMembers } from '@/db/schema'
import { authenticateStaff } from '@/lib/api-team'
import { createSessionToken, SESSION_TTL_MS } from '@/lib/dashboard-auth'
import { createFreelancerToken, FREELANCER_TTL_MS } from '@/lib/freelancer-session'
import { normalizeUsername } from '@/lib/staff-auth'
import { authenticateFreelancer } from '@/lib/freelancer-auth'
import { hasPrincipalEnrollment, loginEnrolledPrincipal, findUsernameEnrollment } from './runtime'
import { AuthProviderError } from './supabase-client'
import type { AuthRealm } from './provider'

type LoginResult = { status: 'authenticated'; token: string; expiresAt: string }
  | { status: 'mfa_required'; challengeToken: string; enrollment?: { qrCode: string; secret: string } }
  | { status: 'invalid_credentials' } | { status: 'unavailable' }

async function enrolled(db: DbConnection, realm: AuthRealm, username: string, password: string, principalId?: string): Promise<LoginResult | null> {
  if (!(await findUsernameEnrollment(db, realm, username)).length && !(principalId && await hasPrincipalEnrollment(db, realm, principalId))) return null
  try {
    const session = await loginEnrolledPrincipal(db, realm, username, password)
    if ('status' in session) return session
    return { status: 'authenticated', ...session }
  } catch (error) {
    return { status: error instanceof AuthProviderError && error.kind === 'invalid_credentials' ? 'invalid_credentials' : 'unavailable' }
  }
}

export async function loginStaff(db: DbConnection, rawUsername: string, password: string): Promise<LoginResult> {
  const username = normalizeUsername(rawUsername)
  if (!username || username.length > 100 || !password || password.length > 1024) return { status: 'invalid_credentials' }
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
  const username = normalizeUsername(rawUsername)
  if (!username || username.length > 100 || !password || password.length > 1024) return { status: 'invalid_credentials' }
  try {
    const [local] = await db.select({ id: freelancerProfiles.id }).from(freelancerProfiles).where(eq(freelancerProfiles.username, username)).limit(1)
    const migrated = await enrolled(db, 'creator', username, password, local?.id)
    if (migrated) return migrated
    const member = await authenticateFreelancer(db, username, password)
    if (!member) return { status: 'invalid_credentials' }
    return { status: 'authenticated', token: createFreelancerToken(member.id, member.sessionVersion), expiresAt: new Date(Date.now() + FREELANCER_TTL_MS).toISOString() }
  } catch { return { status: 'unavailable' } }
}
