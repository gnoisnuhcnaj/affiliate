import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { AGENT_PENDING_COOKIE, resumeAgentAuthorization } from './pending'
import type { DbConnection } from '@/db'
import { agentDelegations, agentDelegationDevices, agentClients, workspaceBridges, workspaceDevices, workspaces } from '@/db/schema'
import { listSessionAgentWorkspaces, resolveWorkspaceSession } from '@/lib/workspaces/session'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { beginAgentConsent, decideAgentConsent, registerAgentClient } from './consent'
import { revokeAgentDelegation } from './delegations'
import { agentConsentCallback } from './callback'
import { reserveAgentAttempt } from './rate-limit'
import { z } from 'zod'
import { AGENT_READ_SCOPE, type AgentAuthorization } from './contract'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'Referrer-Policy': 'no-referrer' }
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const mutation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('register'), client: z.object({ id, name: z.string().min(1).max(100), redirectUris: z.array(z.string().max(2048)).min(1).max(8) }).strict() }).strict(),
  z.object({ action: z.literal('begin'), authorization: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal('resume') }).strict(),
  z.object({ action: z.literal('decide'), consentId: id, confirmation: z.string().regex(/^[A-Za-z0-9_-]{43}$/), decision: z.enum(['approved', 'denied']), deviceIds: z.array(id).min(1).max(32).optional() }).strict(),
  z.object({ action: z.literal('revoke'), delegationId: id }).strict(),
])
/** Workspace picker data for the authenticated browser; no workspace or principal is taken from the request. */
export async function handleAgentWorkspaceChoices(request: Request, db: DbConnection, cookie: string | undefined) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
  try {
    const choices = await listSessionAgentWorkspaces(db, cookie)
    if (!choices) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    return Response.json({ workspaces: choices }, { headers })
  } catch {
    return Response.json({ error: 'Workspace sementara tidak tersedia' }, { status: 503, headers })
  }
}

/** Internal HTTP adapter. Caller provides an opaque browser cookie, trusted origin and restricted pool. */
export async function handleAgentBrowserRequest(request: Request, db: DbConnection, sessionDb: DbConnection, cookie: string | undefined, workspaceId: string, origin: string, pendingHandle?: string, scope: AgentAuthorization['scope'] = AGENT_READ_SCOPE) {
  if (request.method !== 'GET' && !sameOriginMutation(request)) return Response.json({ error: 'Origin ditolak' }, { status: 403, headers })
  try {
    id.parse(workspaceId)
    if (!['GET', 'POST'].includes(request.method)) return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { ...headers, Allow: 'GET, POST' } })
    if (!cookie) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    const body = request.method === 'POST' ? mutation.parse(await readAuthJson(request, 8192)) : null
    if (body?.action === 'resume') {
      if (!pendingHandle) return Response.json({ error: 'Permintaan login agent tidak tersedia' }, { status: 401, headers })
      const consent = await resumeAgentAuthorization(db, sessionDb, { handle: pendingHandle, sessionCookie: cookie, workspaceId, origin }, Date.now(), scope)
      const response = NextResponse.json(consent, { headers })
      response.cookies.set(AGENT_PENDING_COOKIE, '', { path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge: 0 })
      return response
    }
    const session = await resolveWorkspaceSession(sessionDb, cookie, workspaceId)
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    const value = await withWorkspaceTransaction(db, session.principal, workspaceId, async tx => {
      await requireWorkspacePermission(tx, session.principal, workspaceId, '/accounts', 'view')
      if (body?.action === 'register') return registerAgentClient(tx, session.principal, workspaceId, body.client)
      if (body?.action === 'begin') {
        const clientId = z.string().max(100).parse(body.authorization.client_id)
        const [client] = await tx.select({ id: agentClients.id }).from(agentClients).where(and(eq(agentClients.workspaceId, workspaceId), eq(agentClients.id, clientId), eq(agentClients.active, true)))
        if (!client || !await reserveAgentAttempt(tx, workspaceId, client.id, 'consent')) return { error: 'Consent request rate exceeded' }
        try { return await beginAgentConsent(tx, session.principal, workspaceId, origin, body.authorization, Date.now(), scope) }
        catch { return { error: 'Consent unavailable' } }
      }
      if (body?.action === 'decide') {
        const result = await decideAgentConsent(tx, session.principal, workspaceId, origin, { id: body.consentId, confirmation: body.confirmation, decision: body.decision, ...(body.decision === 'approved' ? { deviceIds: body.deviceIds } : {}) }, Date.now(), scope)
        return { callbackUrl: agentConsentCallback(result) }
      }
      if (body?.action === 'revoke') return revokeAgentDelegation(tx, session.principal, workspaceId, body.delegationId)
      const [workspace] = await tx.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId))
      const devices = await tx.select({ id: workspaceDevices.id, name: workspaceDevices.name }).from(workspaceDevices)
        .innerJoin(workspaceBridges, and(eq(workspaceBridges.id, workspaceDevices.bridgeId), eq(workspaceBridges.workspaceId, workspaceDevices.workspaceId)))
        .where(and(eq(workspaceDevices.workspaceId, workspaceId), isNull(workspaceBridges.revokedAt))).limit(32)
      const clients = await tx.select({ id: agentClients.id, name: agentClients.name }).from(agentClients).where(and(eq(agentClients.workspaceId, workspaceId), eq(agentClients.active, true))).limit(100)
      const grants = await tx.select({ id: agentDelegations.id, clientId: agentDelegations.clientId, scope: agentDelegations.scope, expiresAt: agentDelegations.expiresAt, revokedAt: agentDelegations.revokedAt }).from(agentDelegations).where(and(eq(agentDelegations.workspaceId, workspaceId), eq(agentDelegations.identityId, session.context.identityId), eq(agentDelegations.mappingId, session.context.mappingId))).limit(100)
      const approvedDevices = await tx.select({ delegationId: agentDelegationDevices.delegationId, name: workspaceDevices.name }).from(agentDelegationDevices).innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, workspaceId), eq(workspaceDevices.id, agentDelegationDevices.deviceId))).where(eq(agentDelegationDevices.workspaceId, workspaceId))
      return { workspaceName: workspace?.name, devices, clients, grants: grants.filter(grant => !grant.revokedAt && Date.parse(grant.expiresAt) > Date.now()).map(grant => ({ id: grant.id, clientName: clients.find(client => client.id === grant.clientId)?.name ?? 'Client nonaktif', workspaceName: workspace?.name ?? '', deviceNames: approvedDevices.filter(device => device.delegationId === grant.id).map(device => device.name), scope: grant.scope, expiresAt: grant.expiresAt })) }
    })
    return Response.json(value, { status: 'error' in value ? 400 : 200, headers })
  } catch { return Response.json({ error: 'Permintaan agent tidak tersedia' }, { status: 400, headers }) }
}
