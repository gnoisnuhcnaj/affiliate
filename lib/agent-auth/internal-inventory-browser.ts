import 'server-only'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { workspaceBridges, workspaceDevices } from '@/db/schema'
import { requireCompanyOwner } from '@/lib/auth/admin-access'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import { createWorkspaceBridge, revokeWorkspaceBridge } from '@/lib/workspaces/bridge-credentials'
import { reserveInventoryPairing } from './inventory-pairing-budget'
import type { InternalInventoryBinding } from './internal-inventory-policy'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'Referrer-Policy': 'no-referrer' }
const mutation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: z.string().trim().min(1).max(100) }),
  z.strictObject({ action: z.literal('revoke'), bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/) }),
])

/** Internal browser management only. Binding is validated by the runtime, never supplied by the client. */
export async function handleInternalInventoryConnections(request: Request, db: DbConnection, sessionDb: DbConnection, cookie: string | undefined, binding: InternalInventoryBinding) {
  if (!['GET', 'POST'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } })
  if (request.method === 'POST' && !sameOriginMutation(request)) return Response.json({ error: 'Origin ditolak' }, { status: 403, headers })
  if (!cookie) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  try {
    const body = request.method === 'POST' ? mutation.parse(await readAuthJson(request, 2048)) : null
    const session = await resolveWorkspaceSession(sessionDb, cookie, binding.workspaceId)
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    try {
      await requireCompanyOwner(db, { organizationId: binding.organizationId, applicationId: binding.applicationId, issuer: session.principal.issuer }, session.principal.staffId)
    } catch { return Response.json({ error: 'Hanya Founder yang dapat mengelola koneksi internal' }, { status: 403, headers }) }
    const result = await withWorkspaceTransaction(db, session.principal, binding.workspaceId, async tx => {
      await requireWorkspacePermission(tx, session.principal, binding.workspaceId, '/accounts', 'manage')
      if (body?.action === 'create') {
        if (!await reserveInventoryPairing(tx, binding.workspaceId)) return { error: 'Batas pairing tercapai; periksa koneksi yang sudah ada sebelum mencoba lagi' }
        const paired = await createWorkspaceBridge(tx, session.principal, binding.workspaceId, body.name)
        return { pairing: { origin: binding.origin, bridgeId: paired.id, code: paired.code }, expiresAt: paired.expiresAt }
      }
      if (body?.action === 'revoke') {
        await revokeWorkspaceBridge(tx, session.principal, binding.workspaceId, body.bridgeId)
        return { revoked: true }
      }
      // Project status only. Credential/pairing hashes and raw device serials never leave the server.
      const bridges = await tx.select({ id: workspaceBridges.id, name: workspaceBridges.name, paired: sql<boolean>`${workspaceBridges.credentialHash} is not null`, pairingExpiresAt: workspaceBridges.pairingExpiresAt, lastSeenAt: workspaceBridges.lastSeenAt, revokedAt: workspaceBridges.revokedAt })
        .from(workspaceBridges).where(eq(workspaceBridges.workspaceId, binding.workspaceId)).orderBy(desc(workspaceBridges.createdAt), desc(workspaceBridges.id)).limit(100)
      const devices = await tx.select({ id: workspaceDevices.id, bridgeId: workspaceDevices.bridgeId, name: workspaceDevices.name, state: workspaceDevices.state, lastSeenAt: workspaceDevices.lastSeenAt })
        .from(workspaceDevices).where(eq(workspaceDevices.workspaceId, binding.workspaceId)).orderBy(desc(workspaceDevices.lastSeenAt), desc(workspaceDevices.id)).limit(3200)
      return { connections: bridges.map(bridge => ({ ...bridge, devices: devices.filter(device => device.bridgeId === bridge.id) })) }
    })
    if ('error' in result) return Response.json(result, { status: 429, headers: { ...headers, 'Retry-After': '60' } })
    return Response.json(result, { headers })
  } catch { return Response.json({ error: 'Pengelolaan koneksi internal tidak tersedia' }, { status: 400, headers }) }
}
