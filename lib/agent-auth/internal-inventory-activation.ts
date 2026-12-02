import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { workspaceMembers, workspaces } from '@/db/schema'
import { requireCompanyOwner } from '@/lib/auth/admin-access'
import { readAuthRuntimeConfig, type SupabaseRuntimeConfig } from '@/lib/auth/runtime-config'
import type { InternalInventoryBinding } from './internal-inventory-policy'
import { getInternalInventoryRuntimeConnection } from './internal-inventory-runtime'

/** Built only from a verified opaque staff session; never deserialized from a request body. */
export interface InternalInventorySetupPrincipal {
  staffId: string
  identityId: string
  mappingId: string
  issuer: string
  subject: string
  organizationId: string
  applicationId: string
}

export type InternalInventorySetupStatus = 'ready' | 'active' | 'conflict'

export class InternalInventorySetupForbiddenError extends Error {
  constructor() { super('Akses pengelola perusahaan diperlukan'); this.name = 'InternalInventorySetupForbiddenError' }
}
export class InternalInventorySetupConflictError extends Error {
  constructor() { super('Registry workspace berbeda; aktivasi tidak diubah'); this.name = 'InternalInventorySetupConflictError' }
}
export class InternalInventorySetupInputError extends Error {
  constructor() { super('Nama workspace tidak valid'); this.name = 'InternalInventorySetupInputError' }
}
export class InternalInventorySetupUnavailableError extends Error {
  constructor() { super('Aktivasi internal belum siap'); this.name = 'InternalInventorySetupUnavailableError' }
}

/**
 * All runtime prerequisites except workspace registration. `getInternalInventoryRuntimeConnection`
 * validates the feature flag, configured scope, dedicated runtime URL and restricted role without
 * requiring the workspace row that activation is about to create.
 */
export async function getInternalInventorySetupBinding(): Promise<InternalInventoryBinding | null> {
  try {
    return (await getInternalInventoryRuntimeConnection()).binding
  } catch {
    return null
  }
}

async function assertFounder(db: DbConnection, principal: InternalInventorySetupPrincipal, config: SupabaseRuntimeConfig) {
  if (principal.issuer !== config.issuer || principal.organizationId !== config.organizationId ||
    principal.applicationId !== config.applicationId) throw new InternalInventorySetupForbiddenError()
  let owner: Awaited<ReturnType<typeof requireCompanyOwner>>
  try {
    owner = await requireCompanyOwner(db, config, principal.staffId)
  } catch {
    throw new InternalInventorySetupForbiddenError()
  }
  if (owner.identity.id !== principal.identityId || owner.mapping.id !== principal.mappingId ||
    owner.identity.subject !== principal.subject) {
    throw new InternalInventorySetupForbiddenError()
  }
}

/** Fresh company-owner + exact configured issuer/organization/application check. */
export async function requireInternalInventoryFounder(db: DbConnection, principal: InternalInventorySetupPrincipal): Promise<void> {
  let config: ReturnType<typeof readAuthRuntimeConfig>
  try {
    config = readAuthRuntimeConfig(process.env)
  } catch {
    throw new InternalInventorySetupUnavailableError()
  }
  if (config.provider !== 'supabase') throw new InternalInventorySetupUnavailableError()
  await assertFounder(db, principal, config)
}

/**
 * Read-only activation state for the authenticated Founder. A registered workspace that does not
 * match the exact configured id/scope or exact Founder membership is a conflict; POST then refuses
 * without adopting or overwriting anything. An exact workspace without its member is still `ready`
 * because POST only inserts the missing exact member.
 */
export async function readInternalInventorySetupStatus(
  db: DbConnection, principal: InternalInventorySetupPrincipal, binding: InternalInventoryBinding,
): Promise<InternalInventorySetupStatus> {
  const workspaceRows = await db.select({ id: workspaces.id, active: workspaces.active }).from(workspaces)
    .where(and(eq(workspaces.organizationId, binding.organizationId), eq(workspaces.applicationId, binding.applicationId)))
    .limit(2)
  if (workspaceRows.length === 0) {
    const foreign = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, binding.workspaceId)).limit(1)
    return foreign.length ? 'conflict' : 'ready'
  }
  if (workspaceRows.length !== 1 || workspaceRows[0].id !== binding.workspaceId || !workspaceRows[0].active) return 'conflict'
  const members = await db.select({
    identityId: workspaceMembers.identityId, mappingId: workspaceMembers.mappingId,
    organizationId: workspaceMembers.organizationId, applicationId: workspaceMembers.applicationId,
    active: workspaceMembers.active,
  }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, binding.workspaceId)).limit(2)
  if (members.length === 0) return 'ready'
  const exact = members.length === 1 && members[0].identityId === principal.identityId &&
    members[0].mappingId === principal.mappingId && members[0].organizationId === binding.organizationId &&
    members[0].applicationId === binding.applicationId && members[0].active
  return exact ? 'active' : 'conflict'
}

/**
 * Idempotent, single-workspace activation. Never updates IAM, adopts another workspace/member,
 * creates an OAuth client, or changes an existing row. Advisory lock serializes concurrent calls
 * for the exact configured organization/application.
 */
export async function activateInternalInventoryWorkspace(
  db: DbConnection, principal: InternalInventorySetupPrincipal, rawName: string,
): Promise<{ created: boolean }> {
  const name = rawName.trim()
  if (!name || name.length > 100) throw new InternalInventorySetupInputError()

  // Dedicated runtime URL + restricted role are a hard prerequisite before any write.
  let binding: InternalInventoryBinding
  try {
    binding = (await getInternalInventoryRuntimeConnection()).binding
  } catch {
    throw new InternalInventorySetupUnavailableError()
  }

  let config: ReturnType<typeof readAuthRuntimeConfig>
  try {
    config = readAuthRuntimeConfig(process.env)
  } catch {
    throw new InternalInventorySetupUnavailableError()
  }
  if (config.provider !== 'supabase' || config.organizationId !== binding.organizationId ||
    config.applicationId !== binding.applicationId || principal.organizationId !== binding.organizationId ||
    principal.applicationId !== binding.applicationId) throw new InternalInventorySetupUnavailableError()

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`inventory-registration:${binding.organizationId}:${binding.applicationId}`}))`)
    await assertFounder(tx, principal, config)

    const existing = await tx.select({ id: workspaces.id, name: workspaces.name, active: workspaces.active })
      .from(workspaces)
      .where(and(eq(workspaces.organizationId, binding.organizationId), eq(workspaces.applicationId, binding.applicationId)))
      .limit(2)
    if (existing.length > 1) throw new InternalInventorySetupConflictError()

    let created = false
    if (existing.length === 1) {
      if (existing[0].id !== binding.workspaceId || existing[0].name !== name || !existing[0].active) {
        throw new InternalInventorySetupConflictError()
      }
    } else {
      // Never adopt a same-id row from another organization/application scope.
      const foreign = await tx.select({ id: workspaces.id }).from(workspaces)
        .where(eq(workspaces.id, binding.workspaceId)).limit(1)
      if (foreign.length) throw new InternalInventorySetupConflictError()
      await tx.insert(workspaces).values({
        id: binding.workspaceId, organizationId: binding.organizationId,
        applicationId: binding.applicationId, name, active: true,
      })
      created = true
    }

    const members = await tx.select({
      identityId: workspaceMembers.identityId, mappingId: workspaceMembers.mappingId,
      organizationId: workspaceMembers.organizationId, applicationId: workspaceMembers.applicationId,
      active: workspaceMembers.active,
    }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, binding.workspaceId)).limit(2)
    if (members.length > 1) throw new InternalInventorySetupConflictError()
    if (members.length === 1) {
      const member = members[0]
      if (member.identityId !== principal.identityId || member.mappingId !== principal.mappingId ||
        member.organizationId !== binding.organizationId || member.applicationId !== binding.applicationId || !member.active) {
        throw new InternalInventorySetupConflictError()
      }
      return { created }
    }

    await tx.insert(workspaceMembers).values({
      workspaceId: binding.workspaceId, organizationId: binding.organizationId, applicationId: binding.applicationId,
      identityId: principal.identityId, mappingId: principal.mappingId, active: true,
    })
    return { created }
  })
}
