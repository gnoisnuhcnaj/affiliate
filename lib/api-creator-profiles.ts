import 'server-only'
import { isValidAccountPassword } from '@/lib/auth/password-policy'
import { asc, eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { creators, creatorPortalProfiles } from '@/db/schema'
import { provisionNewPrincipal, type ProvisionPrincipalInput } from './auth/provisioning'
import { readAuthRuntimeConfig } from './auth/runtime-config'
import { hashPassword, isValidPassword, isValidUsername, normalizeUsername } from './staff-auth'
import { validateCreator } from './creators'
import { formatCreatorCode } from './creator-space-types'
import { principalMappings, revokePrincipalSessions } from './auth/enrollment-guard'
import { composePersonName, isReservedPersonUsername, personUsernameCandidate } from './auth/person-name'
import { businessDateToday } from './day-window'
export async function listCreatorProfiles(db: DbConnection) {
  const rows = await db.select({ id: creatorPortalProfiles.id, freelancerNumber: creatorPortalProfiles.freelancerNumber, creatorId: creatorPortalProfiles.creatorId, dateJoin: creators.dateJoin, username: creatorPortalProfiles.username, name: creators.name, firstName: creators.firstName, lastName: creators.lastName, archivedAt: creatorPortalProfiles.archivedAt, creatorArchivedAt: creators.archivedAt, employmentStatus: creators.employmentStatus, revision: creatorPortalProfiles.revision, createdAt: creatorPortalProfiles.createdAt }).from(creatorPortalProfiles).innerJoin(creators, eq(creators.id, creatorPortalProfiles.creatorId)).orderBy(asc(creators.nameKey))
  return rows.map(({ freelancerNumber, ...row }) => ({ ...row, freelancerCode: formatCreatorCode(freelancerNumber) }))
}
export type CreateCreatorProfileInput = {
  id?: string; creatorId?: string; name: string; dateJoin: string; username: string; password?: string; email?: string; emailOwnershipConfirmed?: boolean
}
const ENROLLED_PASSWORD_SENTINEL = '!supabase-auth-managed!'

export async function createCreatorProfile(db: DbConnection, input: Omit<CreateCreatorProfileInput, 'dateJoin'> & { dateJoin?: string; firstName?: string; lastName?: string; usernameEntropy?: string },
  options: { provider?: 'legacy' | 'supabase'; provision?: { scope: Omit<ProvisionPrincipalInput, 'realm' | 'principalId' | 'username' | 'email' | 'password' | 'emailOwnershipConfirmed'>; remote: (input: { email: string; password: string; operationId: string; emailOwnershipConfirmed: boolean }) => Promise<{ subject: string }> } } = {}) {
  const structuredName = input.firstName !== undefined || input.lastName !== undefined
    ? composePersonName({ firstName: input.firstName, lastName: input.lastName }) : null
  const name = structuredName?.name ?? input.name.trim()
  if (!name || name.length > 100) throw new Error('Nama wajib diisi, maksimal 100 karakter')
  const usernameInput = input.username ?? (structuredName ? personUsernameCandidate(structuredName, 0, input.usernameEntropy ?? input.id ?? nanoid()) : '')
  const username = normalizeUsername(usernameInput)
  if (!isValidUsername(username)) throw new Error('ID login 3–20 karakter tidak valid')
  if (options.provider === 'supabase') {
    if (!input.password || !isValidAccountPassword(input.password) || !input.email || input.emailOwnershipConfirmed !== true || !options.provision) throw new Error('Email, konfirmasi kepemilikan, dan password minimal 6 karakter diperlukan')
    const creatorId = input.creatorId ?? nanoid(), id = input.id ?? nanoid()
    const result = await provisionNewPrincipal(db, { ...options.provision.scope, realm: 'creator', principalId: id, username,
      email: input.email, emailOwnershipConfirmed: true, password: input.password }, options.provision.remote, async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
      const clean = validateCreator({ name, dateJoin: businessDateToday(), employmentStatus: 'freelance' })
      await tx.insert(creators).values({ id: creatorId, ...clean, firstName: structuredName?.firstName ?? null, lastName: structuredName?.lastName ?? null, nameKey: clean.name.toLowerCase() })
      await tx.insert(creatorPortalProfiles).values({ id, creatorId, username, passwordHash: ENROLLED_PASSWORD_SENTINEL })
      return username
    })
    return { id, state: result.state, identityId: result.identityId, operationId: result.operationId }
  }
  if (!input.password || !isValidPassword(input.password) || input.password.length > 256) throw new Error('Password minimal 6 karakter')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    const clean = validateCreator({ name, dateJoin: businessDateToday(), employmentStatus: 'freelance' })
    const creatorId = nanoid()
    await tx.insert(creators).values({ id: creatorId, ...clean, firstName: structuredName?.firstName ?? null, lastName: structuredName?.lastName ?? null, nameKey: clean.name.toLowerCase() })
    const id = nanoid()
    await tx.insert(creatorPortalProfiles).values({ id, creatorId, username, passwordHash: hashPassword(input.password ?? '') })
    return { id }
  })
}
export async function updateCreatorProfile(db: DbConnection, id: string, input: { expectedRevision: number; username?: string; password?: string; name?: string; firstName?: string; lastName?: string; dateJoin?: string; archived?: boolean }) {
  const mappings = await principalMappings(db, 'creator', id)
  let provider = process.env.AUTH_PROVIDER?.trim() || 'legacy'
  try { provider = readAuthRuntimeConfig(process.env).provider } catch { provider = 'supabase' }
  if (provider === 'supabase' && input.password !== undefined && !mappings.length) {
    throw new Error('Kredensial lokal dinonaktifkan saat Supabase Auth aktif')
  }
  if (mappings.length && (input.username !== undefined || input.password !== undefined)) {
    const [current] = await db.select({ username: creatorPortalProfiles.username }).from(creatorPortalProfiles).where(eq(creatorPortalProfiles.id, id)).limit(1)
    if (input.password !== undefined || (input.username !== undefined && normalizeUsername(input.username) !== current?.username)) {
      throw new Error('Login sudah dikelola Auth pusat; gunakan aksi Reset password terpisah')
    }
  }
  await revokePrincipalSessions(db, 'creator', id)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74293)`)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`freelancer-profile:${id}`}))`)
    const [row] = await tx.select().from(creatorPortalProfiles).where(eq(creatorPortalProfiles.id, id)).limit(1)
    if (!row || row.revision !== input.expectedRevision) throw new Error('Profil sudah berubah')
    if (input.dateJoin !== undefined) throw new Error('Tanggal bergabung dikelola sistem')
    if (input.name !== undefined || input.firstName !== undefined || input.lastName !== undefined) {
      const [creator] = await tx.select().from(creators).where(eq(creators.id, row.creatorId)).limit(1)
      const person = input.firstName !== undefined || input.lastName !== undefined
        ? composePersonName({ firstName: input.firstName ?? creator.firstName, lastName: input.lastName ?? creator.lastName }) : null
      if (!person && creator.firstName && creator.lastName && input.name !== creator.name) throw new Error('Gunakan nama depan dan nama belakang')
      const name = person?.name ?? input.name?.trim() ?? creator.name
      if (!name || name.length > 100) throw new Error('Nama maksimal 100 karakter')
      await tx.update(creators).set({ name, ...(person ? { firstName: person.firstName, lastName: person.lastName } : {}), nameKey: name.toLowerCase(), revision: creator.revision + 1, updatedAt: new Date().toISOString() }).where(eq(creators.id, row.creatorId))
    }
    const username = input.username === undefined ? row.username : normalizeUsername(input.username)
    if (!isValidUsername(username) || (input.password !== undefined && (!isValidPassword(input.password) || input.password.length > 256))) throw new Error('ID login atau password tidak valid')
    await tx.update(creatorPortalProfiles).set({ username, ...(input.password !== undefined ? { passwordHash: hashPassword(input.password) } : {}), ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date().toISOString() : null } : {}), sessionVersion: row.sessionVersion + 1, revision: row.revision + 1, updatedAt: new Date().toISOString() }).where(eq(creatorPortalProfiles.id, id))
  })
}
