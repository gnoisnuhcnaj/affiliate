import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import type { DbConnection } from '@/db'
import { agentClients, agentPendingAuthorizations } from '@/db/schema'
import { decryptSecret, encryptSecret } from '@/lib/crypto'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { parseAgentAuthorizationRequest } from './authorize'
import { AGENT_CODE_TTL_MS, AGENT_CONTROL_SCOPE, AGENT_READ_SCOPE, parseAgentAuthorization, type AgentScopeAllowance } from './contract'
import { beginAgentConsent } from './consent'
import { reserveAgentAttempt } from './rate-limit'

export const AGENT_PENDING_COOKIE = '__Host-agent_oauth_pending'
/** Separate handle for native control: both flows can be pending at once, and the native consent
 * page is a different fixed return path. */
export const AGENT_NATIVE_PENDING_COOKIE = '__Host-agent_native_oauth_pending'
const handlePattern = /^ap1_[A-Za-z0-9_-]{43}$/
/** Fixed, scope-derived consent path. Never built from caller input such as redirect_uri.
 * Unauthenticated browsers are redirected to /login?next=... by proxy.ts; logged-in users
 * proceed straight to consent without an extra login hop.
 */
export function agentLoginPath(scope: AgentScopeAllowance): string {
  const control = Array.isArray(scope) ? scope.includes(AGENT_CONTROL_SCOPE) : scope === AGENT_CONTROL_SCOPE
  return control ? '/agent-access/native' : '/agent-access'
}
/** The pending handle cookie follows the same scope allowance as the staged request. */
export function agentPendingCookieName(scope: AgentScopeAllowance): string {
  const control = Array.isArray(scope) ? scope.includes(AGENT_CONTROL_SCOPE) : scope === AGENT_CONTROL_SCOPE
  return control ? AGENT_NATIVE_PENDING_COOKIE : AGENT_PENDING_COOKIE
}

async function withPendingHandle<T>(db: DbConnection, handle: string, action: (tx: DbConnection, hash: string) => Promise<T>) {
  if (!handlePattern.test(handle)) throw new Error('Invalid pending authorization')
  const hash = createHash('sha256').update(handle).digest('hex')
  return db.transaction(async transaction => {
    const tx = transaction as DbConnection
    const role = await tx.execute(sql`select 1 from pg_roles r join pg_class c on c.oid = 'public.agent_pending_authorizations'::regclass where r.rolname = current_user and not r.rolsuper and not r.rolbypassrls and not pg_has_role(current_user, c.relowner, 'USAGE')`)
    if (('rows' in role ? role.rows : role).length !== 1) throw new Error('Restricted pending authorization role required')
    await tx.execute(sql`select set_config('app.agent_pending_hash', ${hash}, true)`)
    return action(tx, hash)
  })
}

class PendingAllocationLimitError extends Error {}

/** Internal only. The caller must enforce the release gate and edge limits before allocating a record. */
export async function stageAgentAuthorization(db: DbConnection, request: Request, origin: string, now = Date.now(), scope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const params = parseAgentAuthorizationRequest(request, origin, scope)
  const handle = `ap1_${randomBytes(32).toString('base64url')}`
  await withPendingHandle(db, handle, async (tx, handleHash) => {
    const reservation = await tx.execute(sql`select public.agent_reserve_pending_allocation() as reserved`)
    const rows = 'rows' in reservation ? reservation.rows : reservation
    if (rows[0]?.reserved !== true) throw new PendingAllocationLimitError()
    await tx.insert(agentPendingAuthorizations).values({
      handleHash, payloadEncrypted: encryptSecret(JSON.stringify(params)), expiresAt: new Date(now + AGENT_CODE_TTL_MS).toISOString(),
    })
  })
  return {
    loginPath: agentLoginPath(scope),
    cookie: { name: agentPendingCookieName(scope), value: handle, path: '/', httpOnly: true, secure: true, sameSite: 'lax' as const, maxAge: AGENT_CODE_TTL_MS / 1000 },
  }
}

/** Internal HTTP entrypoint; the public wrapper stays release-blocked. */
export async function handleAgentAuthorizationStart(request: Request, db: DbConnection, origin: string, scope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
  try {
    const staged = await stageAgentAuthorization(db, request, origin, Date.now(), scope)
    const response = NextResponse.redirect(new URL(staged.loginPath, origin), { status: 303, headers })
    response.cookies.set(staged.cookie)
    return response
  } catch (error) {
    if (error instanceof PendingAllocationLimitError) {
      return Response.json({ error: 'temporarily_unavailable' }, { status: 429, headers: { ...headers, 'Retry-After': '60' } })
    }
    return Response.json({ error: 'authorization_unavailable' }, { status: 400, headers })
  }
}

/** Selected workspace is only a selector. Login and workspace membership are verified before consuming the request. */
export async function resumeAgentAuthorization(db: DbConnection, sessionDb: DbConnection, input: { handle: string; sessionCookie: string | undefined; workspaceId: string; origin: string }, now = Date.now(), scope: AgentScopeAllowance = AGENT_READ_SCOPE) {
  if (!handlePattern.test(input.handle) || !/^[A-Za-z0-9_-]{1,100}$/.test(input.workspaceId)) throw new Error('Invalid pending authorization')
  const session = await resolveWorkspaceSession(sessionDb, input.sessionCookie, input.workspaceId)
  if (!session || session.context.workspaceId !== input.workspaceId) throw new Error('Workspace access unavailable')
  return withPendingHandle(db, input.handle, async (tx, hash) => {
    // DELETE ... RETURNING admits only one consumer; a failed consent start rolls it back.
    const [pending] = await tx.delete(agentPendingAuthorizations).where(eq(agentPendingAuthorizations.handleHash, hash)).returning()
    if (!pending || !(Date.parse(pending.expiresAt) > now)) throw new Error('Pending authorization unavailable')
    const params = parseAgentAuthorization(JSON.parse(decryptSecret(pending.payloadEncrypted)), input.origin, scope)
    const workspaceId = session.context.workspaceId
    return withWorkspaceTransaction(tx, session.principal, workspaceId, async scoped => {
      const [client] = await scoped.select({ id: agentClients.id }).from(agentClients).where(and(
        eq(agentClients.workspaceId, workspaceId), eq(agentClients.id, params.client_id), eq(agentClients.active, true),
      ))
      if (!client) throw new Error('OAuth client unavailable')
      if (!await reserveAgentAttempt(scoped, workspaceId, client.id, 'consent', now)) throw new Error('Consent request rate exceeded')
      return beginAgentConsent(scoped, session.principal, workspaceId, input.origin, params, now, scope)
    })
  })
}
