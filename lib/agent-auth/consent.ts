import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentClients, agentConsentRequests, iamMemberships, teamMembers } from '@/db/schema'
import { memberColumns, memberToView } from '@/lib/api-team'
import { encryptSecret, decryptSecret } from '@/lib/crypto'
import { canManageDeviceConnections } from '@/lib/pages'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'
import { WorkspaceAccessError } from '@/lib/workspaces/errors'
import { AGENT_CODE_TTL_MS, AGENT_CONTROL_DEFAULT_TTL_MS, AGENT_CONTROL_SCOPE, AGENT_CONTROL_TTL_MS, AGENT_FAMILY_TTL_MS, AGENT_READ_SCOPE, isValidAgentDelegationExpiry, parseAgentAuthorization, validateAgentRedirect, type AgentScopeAllowance } from './contract'
import { createAgentDelegation } from './delegations'
import { issueAgentAuthorizationCode } from './authorization-codes'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')

/** Enforces Founder or explicit `canManageDeviceConnections` Admin grant for `devices:control`. */
async function requireDeviceConnectionControlAccess(
  tx: DbConnection,
  principal: VerifiedWorkspacePrincipal,
  workspaceId: string,
) {
  const controlContext = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
  const [row] = await tx
    .select({
      member: memberColumns,
      membershipRole: iamMemberships.role,
    })
    .from(teamMembers)
    .innerJoin(
      iamMemberships,
      and(
        eq(iamMemberships.organizationId, controlContext.organizationId),
        eq(iamMemberships.identityId, controlContext.identityId),
        eq(iamMemberships.active, true),
      ),
    )
    .where(
      and(
        eq(teamMembers.id, controlContext.staffId),
        eq(teamMembers.type, 'human'),
        eq(teamMembers.status, 'active'),
      ),
    )
    .limit(1)
  if (!row) throw new WorkspaceAccessError('Akses koneksi perangkat ditolak')
  const baseMember = memberToView(row.member)
  const member =
    row.membershipRole === 'owner' && row.member.role === 'admin'
      ? { ...baseMember, accountLevel: 'founder' as const }
      : baseMember
  if (!canManageDeviceConnections(member)) {
    throw new WorkspaceAccessError('Akses koneksi perangkat ditolak')
  }
  return controlContext
}
const clientSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), name: z.string().trim().min(1).max(100), redirectUris: z.array(z.string().max(2048)).min(1).max(8) }).strict()
/** Explicit internal registration, not unrestricted dynamic registration or metadata fetching. */
export async function registerAgentClient(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, input: unknown) {
  const value = clientSchema.parse(input)
  for (const uri of value.redirectUris) validateAgentRedirect(uri, [uri])
  if (new Set(value.redirectUris).size !== value.redirectUris.length) throw new Error('Duplicate redirect URI')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'manage')
    await tx.insert(agentClients).values({ workspaceId, ...value })
    return { id: value.id, name: value.name }
  })
}
/** Principal must be derived from a verified browser session; no request-supplied principal is trusted. */
export async function beginAgentConsent(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, origin: string, input: unknown, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const params = parseAgentAuthorization(input, origin, allowedScope)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const context = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'view')
    const [client] = await tx.select().from(agentClients).where(and(eq(agentClients.workspaceId, workspaceId), eq(agentClients.id, params.client_id)))
    if (!client?.active) throw new Error('OAuth client unavailable')
    validateAgentRedirect(params.redirect_uri, client.redirectUris)
    const id = nanoid(), confirmation = randomBytes(32).toString('base64url'), expiresAt = new Date(now + AGENT_CODE_TTL_MS).toISOString()
    await tx.insert(agentConsentRequests).values({ id, workspaceId, clientId: client.id, identityId: context.identityId, mappingId: context.mappingId, payloadEncrypted: encryptSecret(JSON.stringify(params)), confirmationHash: hash(confirmation), expiresAt })
    return { id, confirmation, expiresAt, client: { id: client.id, name: client.name }, scope: params.scope, redirectUri: params.redirect_uri }
  })
}
const decisionSchema = z.discriminatedUnion('decision', [
  z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), confirmation: z.string().regex(/^[A-Za-z0-9_-]{43}$/), decision: z.literal('denied') }).strict(),
  z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), confirmation: z.string().regex(/^[A-Za-z0-9_-]{43}$/), decision: z.literal('approved'), deviceIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)).min(1).max(32), expiresAt: z.iso.datetime().optional() }).strict(),
])
export async function decideAgentConsent(db: DbConnection, principal: VerifiedWorkspacePrincipal, workspaceId: string, origin: string, input: unknown, now = Date.now(), allowedScope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const value = decisionSchema.parse(input)
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const context = await requireWorkspacePermission(tx, principal, workspaceId, '/accounts', 'view')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-consent:${value.id}`}))`)
    const [request] = await tx.select().from(agentConsentRequests).where(and(eq(agentConsentRequests.workspaceId, workspaceId), eq(agentConsentRequests.id, value.id)))
    const expected = hash(value.confirmation)
    if (!request || request.decidedAt || request.identityId !== context.identityId || request.mappingId !== context.mappingId || !Number.isFinite(Date.parse(request.expiresAt)) || Date.parse(request.expiresAt) <= now || request.confirmationHash.length !== expected.length || !timingSafeEqual(Buffer.from(request.confirmationHash), Buffer.from(expected))) throw new Error('Consent request unavailable')
    const [client] = await tx.select().from(agentClients).where(and(eq(agentClients.workspaceId, workspaceId), eq(agentClients.id, request.clientId)))
    if (!client?.active) throw new Error('OAuth client unavailable')
    const params = parseAgentAuthorization(JSON.parse(decryptSecret(request.payloadEncrypted)), origin, allowedScope)
    if (params.scope === AGENT_CONTROL_SCOPE) await requireDeviceConnectionControlAccess(tx, principal, workspaceId)
    if (params.client_id !== client.id) throw new Error('Consent client mismatch')
    validateAgentRedirect(params.redirect_uri, client.redirectUris)
    const updated = await tx.update(agentConsentRequests).set({ decidedAt: new Date(now).toISOString(), decision: value.decision }).where(and(eq(agentConsentRequests.workspaceId, workspaceId), eq(agentConsentRequests.id, value.id), isNull(agentConsentRequests.decidedAt))).returning()
    if (updated.length !== 1) throw new Error('Consent already decided')
    if (value.decision === 'denied') return { decision: 'denied' as const, redirectUri: params.redirect_uri, state: params.state, error: 'access_denied' }
    const isControl = params.scope === AGENT_CONTROL_SCOPE
    const maxTtl = isControl ? AGENT_CONTROL_TTL_MS : AGENT_FAMILY_TTL_MS
    const defaultTtl = AGENT_CONTROL_DEFAULT_TTL_MS
    const expiresAt = value.expiresAt ?? new Date(now + defaultTtl).toISOString()
    if (!isValidAgentDelegationExpiry(expiresAt, now, maxTtl)) throw new Error('Invalid delegation expiry')
    const delegation = await createAgentDelegation(tx, principal, workspaceId, origin, { clientId: client.id, deviceIds: value.deviceIds, scope: params.scope, expiresAt }, now, allowedScope)
    const result = await issueAgentAuthorizationCode(tx, principal, workspaceId, delegation.id, origin, client, params, now, allowedScope)
    return { decision: 'approved' as const, delegationId: delegation.id, ...result }
  })
}
