import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { creators, freelancerProfiles, iamAudit, iamGrants, iamIdentities, iamMemberships, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { requireCompanyOwner } from './admin-access'
import { readAuthRuntimeConfig } from './runtime-config'
import type { AuthRealm } from './provider'
import { isInvitationsEnabled, isSelfServiceEnabled } from './self-service'

export type AccountAuthState = 'none' | 'pending' | 'uncertain' | 'provisioned' | 'failed'
export type AccountAuthView = { state: AccountAuthState; identityId?: string; operationId?: string; canReset?: boolean; email?: string; emailVerified?: boolean }
export type AccountManagementView = { provider: 'legacy' | 'supabase' | 'unavailable'; canManage: boolean; currentStaffId: string; selfServiceEnabled?: boolean; invitationsEnabled?: boolean }

export async function getAccountManagement(db: DbConnection, currentStaffId: string): Promise<AccountManagementView> {
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'legacy') return { provider: 'legacy', canManage: true, currentStaffId, selfServiceEnabled: false, invitationsEnabled: false }
    const [adminConfig, owner] = await Promise.all([
      Promise.resolve().then(() => readAuthRuntimeConfig(process.env, { admin: true })).catch(() => null),
      requireCompanyOwner(db, config, currentStaffId).then(() => true).catch(() => false),
    ])
    return { provider: adminConfig ? 'supabase' : 'unavailable', canManage: Boolean(adminConfig && owner), currentStaffId, selfServiceEnabled: Boolean(adminConfig && isSelfServiceEnabled()), invitationsEnabled: Boolean(adminConfig && isInvitationsEnabled()) }
  } catch {
    return { provider: 'unavailable', canManage: false, currentStaffId, selfServiceEnabled: false, invitationsEnabled: false }
  }
}

export async function listPrincipalAuthViews(db: DbConnection, realm: AuthRealm, principalIds: string[], currentStaffId: string,
  accountManagement: AccountManagementView) {
  const result = new Map<string, AccountAuthView>(principalIds.map(id => [id, { state: 'none' }]))
  if (principalIds.length === 0) return result
  let config: ReturnType<typeof readAuthRuntimeConfig> | undefined
  try { config = readAuthRuntimeConfig(process.env) } catch { /* Keep enrollment markers visible without scoped identifiers. */ }
  const principalColumn = realm === 'staff' ? iamPrincipalMappings.staffId : iamPrincipalMappings.creatorProfileId
  const rows = await db.select({ mapping: iamPrincipalMappings, identity: iamIdentities, operation: iamProvisionOperations })
    .from(iamPrincipalMappings).innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
    .leftJoin(iamProvisionOperations, eq(iamProvisionOperations.identityId, iamIdentities.id))
    .where(and(eq(iamPrincipalMappings.realm, realm), inArray(principalColumn, principalIds)))
  for (const row of rows) {
    const principalId = realm === 'staff' ? row.mapping.staffId : row.mapping.creatorProfileId
    if (!principalId || !result.has(principalId)) continue
    const state: Exclude<AccountAuthState, 'none'> = (['pending', 'uncertain', 'provisioned', 'failed'] as const).includes(row.identity.state as Exclude<AccountAuthState, 'none'>)
      ? row.identity.state as Exclude<AccountAuthState, 'none'> : 'failed'
    const scopedConfig = accountManagement.provider !== 'legacy' && config?.provider === 'supabase' ? config : undefined
    const scoped = Boolean(scopedConfig && row.mapping.organizationId === scopedConfig.organizationId &&
      row.mapping.applicationId === scopedConfig.applicationId && row.identity.issuer === scopedConfig.issuer)
    const resetProof = state === 'uncertain'
      ? await db.select({ id: iamAudit.id }).from(iamAudit)
        .where(and(eq(iamAudit.identityId, row.identity.id), eq(iamAudit.action, 'reset_uncertain'))).limit(1).then(items => items.length > 0)
      : false
    let principalEligible = false
    let selfOwner = false
    const mayReset = accountManagement.provider === 'supabase' && accountManagement.canManage
    if (scopedConfig && scoped && mayReset && row.mapping.active && row.identity.active && row.identity.subject) {
      if (realm === 'staff' && row.mapping.staffId === currentStaffId) {
        const [membership] = await db.select({ role: iamMemberships.role }).from(iamMemberships)
          .where(and(eq(iamMemberships.identityId, row.identity.id), eq(iamMemberships.organizationId, scopedConfig.organizationId), eq(iamMemberships.active, true), eq(iamMemberships.role, 'owner'))).limit(1)
        selfOwner = Boolean(membership)
      }
      let hasRequiredGrant = true
      if (realm === 'staff') {
        const [grant] = await db.select({ id: iamGrants.identityId }).from(iamGrants)
          .where(and(eq(iamGrants.identityId, row.identity.id), eq(iamGrants.organizationId, scopedConfig.organizationId), eq(iamGrants.applicationId, scopedConfig.applicationId), eq(iamGrants.active, true))).limit(1)
        hasRequiredGrant = Boolean(grant)
      }
      if (hasRequiredGrant && realm === 'staff' && row.mapping.staffId) {
        const [member] = await db.select({ id: teamMembers.id }).from(teamMembers)
          .where(and(eq(teamMembers.id, row.mapping.staffId), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'))).limit(1)
        principalEligible = Boolean(member)
      } else if (hasRequiredGrant && realm === 'creator' && row.mapping.creatorProfileId) {
        const [profile] = await db.select({ id: freelancerProfiles.id }).from(freelancerProfiles)
          .innerJoin(creators, eq(creators.id, freelancerProfiles.creatorId))
          .where(and(eq(freelancerProfiles.id, row.mapping.creatorProfileId), isNull(freelancerProfiles.archivedAt), isNull(creators.archivedAt), eq(creators.employmentStatus, 'freelance'))).limit(1)
        principalEligible = Boolean(profile)
      }
    }
    result.set(principalId, { state, ...(scoped ? { identityId: row.identity.id, email: row.identity.email, emailVerified: state === 'provisioned' && row.operation?.emailOwnershipConfirmed === true, ...(row.operation ? { operationId: row.operation.id } : {}) } : {}),
      ...(scoped ? { canReset: mayReset && principalEligible && !selfOwner && row.operation?.emailOwnershipConfirmed === true && (state === 'provisioned' || resetProof) } : {}) })
  }
  return result
}
