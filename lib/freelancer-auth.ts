import 'server-only'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { getDbOrThrow } from '@/db'
import { creators, freelancerProfiles } from '@/db/schema'
import { FREELANCER_COOKIE, parseFreelancerToken } from './freelancer-session'
import { sessionSecret } from './session-config'
import { normalizeUsername, verifyPasswordHash } from './staff-auth'
import { hasPrincipalEnrollment, resolveProviderSession } from './auth/runtime'
import { isOpaqueSessionToken } from './auth/session-store'

export async function freelancerIdentity(db: DbConnection, token: string | undefined) {
  if (isOpaqueSessionToken(token)) {
    const provider = await resolveProviderSession(db, token, 'creator').catch(() => null)
    if (!provider) return null
    const [row] = await db.select({ profile: freelancerProfiles, name: creators.name }).from(freelancerProfiles)
      .innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, provider.principalId)).limit(1)
    return row ? { id: row.profile.id, creatorId: row.profile.creatorId, username: row.profile.username, name: row.name, sessionVersion: row.profile.sessionVersion } : null
  }
  const session = parseFreelancerToken(token)
  if (!session || await hasPrincipalEnrollment(db, 'creator', session.profileId)) return null
  const [row] = await db.select({ profile: freelancerProfiles, name: creators.name, creatorArchived: creators.archivedAt, creatorStatus: creators.employmentStatus }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.id, session.profileId)).limit(1)
  if (!row || row.profile.archivedAt || row.creatorArchived || row.creatorStatus !== 'freelance' || row.profile.sessionVersion !== session.sessionVersion) return null
  return { id: row.profile.id, creatorId: row.profile.creatorId, username: row.profile.username, name: row.name, sessionVersion: row.profile.sessionVersion }
}
export async function authenticateFreelancer(db: DbConnection, username: string, password: string) {
  const [row] = await db.select({ profile: freelancerProfiles, name: creators.name, archived: creators.archivedAt, status: creators.employmentStatus }).from(freelancerProfiles).innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId)).where(eq(freelancerProfiles.username, normalizeUsername(username))).limit(1)
  if (!row || row.profile.archivedAt || row.archived || row.status !== 'freelance' || !verifyPasswordHash(password, row.profile.passwordHash)) return null
  return { id: row.profile.id, name: row.name, sessionVersion: row.profile.sessionVersion }
}
export async function requireFreelancer() {
  if (!sessionSecret()) return { ok: false as const, response: NextResponse.json({ error: 'Login Creator Space belum dikonfigurasi di server' }, { status: 503 }) }
  const db = await getDbOrThrow()
  const identity = await freelancerIdentity(db, (await cookies()).get(FREELANCER_COOKIE)?.value)
  if (!identity) return { ok: false as const, response: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) }
  return { ok: true as const, identity, db }
}
export function checkFreelancerOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  return null
}
