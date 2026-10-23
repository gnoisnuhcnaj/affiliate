import 'server-only'
import { isValidAccountPassword } from '@/lib/auth/password-policy'
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { iamApplications, iamAudit, iamGrants, iamIdentities, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { normalizeUsername, isValidUsername } from '@/lib/staff-auth'
import type { SupabaseRuntimeConfig } from './runtime-config'

type OwnerCredentials = { email: string; password: string; emailOwnershipConfirmed: boolean }
type RemoteProvision = (input: OwnerCredentials & { operationId: string }) => Promise<{ subject: string }>
type Reservation = { identityId: string; mappingId: string; operationId: string; staffId: string }

export class OwnerSetupClosedError extends Error {
  constructor() { super('Setup awal sudah tertutup: staff atau registry perusahaan sudah ada') }
}

/** Global fresh-registry initialization only, not a new-app enrollment shortcut. */
export async function initialOwnerAvailable(db: DbConnection): Promise<boolean> {
  if ((await db.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.type, 'human')).limit(1)).length) return false
  const tables = [iamOrganizations, iamApplications, iamIdentities, iamPrincipalMappings, iamProvisionOperations, iamMemberships, iamGrants] as const
  for (const table of tables) {
    if ((await db.select().from(table).limit(1)).length) return false
  }
  return true
}

function validatedCredentials(input: OwnerCredentials): OwnerCredentials {
  const email = input.email.trim().toLowerCase()
  if (!z.email().safeParse(email).success || input.emailOwnershipConfirmed !== true || !isValidAccountPassword(input.password)) throw new Error('Data owner tidak valid')
  return { email, password: input.password, emailOwnershipConfirmed: true }
}

async function reserveOwner(db: DbConnection, config: SupabaseRuntimeConfig, reservation: Reservation, username: string, email: string) {
  await db.insert(iamOrganizations).values({ id: config.organizationId, name: 'Company' })
  await db.insert(iamApplications).values({ id: config.applicationId, name: config.applicationId })
  await db.insert(iamIdentities).values({ id: reservation.identityId, issuer: config.issuer, realm: 'staff', username, email })
  await db.insert(iamPrincipalMappings).values({ id: reservation.mappingId, identityId: reservation.identityId,
    organizationId: config.organizationId, applicationId: config.applicationId, realm: 'staff', staffId: reservation.staffId })
  await db.insert(iamProvisionOperations).values({ id: reservation.operationId, identityId: reservation.identityId,
    createdByStaffId: reservation.staffId, emailOwnershipConfirmed: true })
  await db.insert(iamAudit).values({ id: randomUUID(), identityId: reservation.identityId, actorStaffId: reservation.staffId,
    action: 'fresh_owner_requested' })
}

async function provisionReservedOwner(db: DbConnection, config: SupabaseRuntimeConfig, reservation: Reservation, input: OwnerCredentials, remote: RemoteProvision) {
  const { identityId, operationId, staffId } = reservation
  let subject: string
  try {
    const result = await remote({ ...input, operationId })
    if (!z.uuid().safeParse(result.subject).success) throw new Error('Identitas tidak valid')
    subject = result.subject
  } catch {
    await db.transaction(async tx => {
      await tx.update(iamIdentities).set({ state: 'uncertain' }).where(eq(iamIdentities.id, identityId))
      await tx.update(iamProvisionOperations).set({ state: 'uncertain' }).where(eq(iamProvisionOperations.id, operationId))
    })
    return { state: 'uncertain' as const, identityId, operationId, staffId }
  }
  // Preserve the returned UUID if local finalization fails. Never compensate by
  // deleting the remote user or adopting an unrelated account by email.
  await db.update(iamProvisionOperations).set({ remoteSubject: subject }).where(eq(iamProvisionOperations.id, operationId))
  await db.transaction(async tx => {
    await tx.update(iamIdentities).set({ subject, state: 'provisioned' }).where(eq(iamIdentities.id, identityId))
    await tx.update(iamProvisionOperations).set({ state: 'provisioned' }).where(eq(iamProvisionOperations.id, operationId))
    await tx.insert(iamMemberships).values({ organizationId: config.organizationId, identityId, role: 'owner' })
    await tx.insert(iamGrants).values({ organizationId: config.organizationId, applicationId: config.applicationId, identityId })
    const [activated] = await tx.update(teamMembers).set({ status: 'active' }).where(eq(teamMembers.id, staffId)).returning()
    if (!activated) throw new Error('Reservasi owner berubah sebelum aktivasi')
    await tx.insert(iamAudit).values({ id: randomUUID(), identityId, actorStaffId: staffId, action: 'fresh_owner_completed' })
  })
  return { state: 'provisioned' as const, identityId, operationId, staffId }
}


/** Empty-install setup: no legacy credential or authenticated session required. */
export async function createFirstSupabaseOwner(db: DbConnection, config: SupabaseRuntimeConfig,
  input: OwnerCredentials & { name: string; username: string }, remote: RemoteProvision,
) {
  const credentials = validatedCredentials(input)
  const username = normalizeUsername(input.username)
  const name = input.name.trim()
  if (!name || name.length > 100 || !isValidUsername(username)) throw new Error('Nama atau username tidak valid')
  const reservation: Reservation = { identityId: randomUUID(), mappingId: randomUUID(), operationId: randomUUID(), staffId: randomUUID() }
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(740019)`)
    // Serialize the empty check with ordinary writes too, not just setup callers.
    await tx.execute(sql`lock table public.team_members, iam.organizations, iam.applications, iam.identities,
      iam.principal_mappings, iam.provision_operations, iam.memberships, iam.application_grants in share row exclusive mode`)
    if (!await initialOwnerAvailable(tx as DbConnection)) throw new OwnerSetupClosedError()
    await tx.insert(teamMembers).values({ id: reservation.staffId, name, type: 'human', status: 'inactive',
      username, passwordHash: null, role: 'admin', allowedPages: null })
    await reserveOwner(tx as DbConnection, config, reservation, username, credentials.email)
  })
  return provisionReservedOwner(db, config, reservation, credentials, remote)
}
