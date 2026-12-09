import 'server-only'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { getDbOrThrow } from '@/db'
import { creators, creatorPortalProfiles } from '@/db/schema'
import { CREATOR_PORTAL_COOKIE, parseCreatorPortalToken } from './creator-portal-session'
import { sessionSecret } from './session-config'
import { normalizeUsername, verifyPasswordHash } from './staff-auth'
import { hasPrincipalEnrollment, resolveProviderSession } from './auth/runtime'
import { isOpaqueSessionToken } from './auth/session-store'
import { sameOriginMutation } from './auth/request-security'

export async function creatorPortalIdentity(db: DbConnection, token: string | undefined) {
  if (isOpaqueSessionToken(token)) {
    const provider = await resolveProviderSession(db, token, 'creator')
    if (!provider) return null
    const [row] = await db.select({ profile: creatorPortalProfiles, name: creators.name }).from(creatorPortalProfiles)
      .innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, provider.principalId)).limit(1)
    return row ? { id: row.profile.id, creatorId: row.profile.creatorId, username: row.profile.username, name: row.name, sessionVersion: row.profile.sessionVersion } : null
  }
  const session = parseCreatorPortalToken(token)
  if (!session || await hasPrincipalEnrollment(db, 'creator', session.profileId)) return null
  const [row] = await db.select({ profile: creatorPortalProfiles, name: creators.name, creatorArchived: creators.archivedAt, creatorStatus: creators.employmentStatus }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.id, session.profileId)).limit(1)
  if (!row || row.profile.archivedAt || row.creatorArchived || row.creatorStatus !== 'freelance' || row.profile.sessionVersion !== session.sessionVersion) return null
  return { id: row.profile.id, creatorId: row.profile.creatorId, username: row.profile.username, name: row.name, sessionVersion: row.profile.sessionVersion }
}
export async function authenticateCreatorPortal(db: DbConnection, username: string, password: string) {
  const [row] = await db.select({ profile: creatorPortalProfiles, name: creators.name, archived: creators.archivedAt, status: creators.employmentStatus }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).where(eq(creatorPortalProfiles.username, normalizeUsername(username))).limit(1)
  if (!row || row.profile.archivedAt || row.archived || row.status !== 'freelance' || !verifyPasswordHash(password, row.profile.passwordHash)) return null
  return { id: row.profile.id, name: row.name, sessionVersion: row.profile.sessionVersion }
}
export async function requireCreatorPortal() {
  if (!sessionSecret()) return { ok: false as const, response: NextResponse.json({ error: 'Login Creator Space belum dikonfigurasi di server' }, { status: 503 }) }
  try {
    const db = await getDbOrThrow()
    const identity = await creatorPortalIdentity(db, (await cookies()).get(CREATOR_PORTAL_COOKIE)?.value)
    if (!identity) return { ok: false as const, response: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) }
    return { ok: true as const, identity, db }
  } catch {
    return { ok: false as const, response: NextResponse.json({ error: 'Layanan autentikasi tidak tersedia' }, { status: 503 }) }
  }
}
export function checkCreatorPortalOrigin(request: Request): NextResponse | null {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  return null
}
