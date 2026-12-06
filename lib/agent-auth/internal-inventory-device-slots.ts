import 'server-only'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { getActiveStaffMember } from '@/lib/api-team'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { canManageDeviceConnections } from '@/lib/pages'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import {
  assignAccountIdentityToDevice,
  assignPlatformAccountToDevice,
  listWorkspaceDeviceAccountSlots,
  queueDeviceAccountCheck,
  unassignAccountIdentityFromDevice,
  unassignPlatformAccountFromDevice,
} from '@/lib/workspaces/device-account-slots'
import {
  WorkspaceAccessError,
  WorkspaceConflictError,
  WorkspaceInputError,
} from '@/lib/workspaces/errors'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import type { InternalInventoryBinding } from './internal-inventory-policy'

const headers = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
  'Referrer-Policy': 'no-referrer',
}

const mutationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('assign'),
    deviceId: z.string().trim().min(1).max(100),
    identityUsername: z.string().trim().min(1).max(120),
    slotNumber: z.union([z.literal(1), z.literal(2)]).optional(),
  }),
  z.strictObject({
    action: z.literal('unassign'),
    identityUsername: z.string().trim().min(1).max(120),
  }),
  z.strictObject({
    action: z.literal('assign_platform_account'),
    deviceId: z.string().trim().min(1).max(100),
    accountId: z.string().trim().min(1).max(120),
    slotNumber: z.union([z.literal(1), z.literal(2)]).optional(),
  }),
  z.strictObject({
    action: z.literal('unassign_platform_account'),
    accountId: z.string().trim().min(1).max(120),
  }),
  z.strictObject({
    action: z.literal('queue_device_check'),
    deviceId: z.string().trim().min(1).max(100).optional(),
  }),
])

/**
 * Browser management endpoint for device account slots (max 2 Akun Konten per HP).
 * Validates session & restricted-role permissions first, then operates against `sessionDb`
 * so accounts and auto-migrated slot records stay consistent.
 */
export async function handleInternalInventoryDeviceSlots(
  request: Request,
  db: DbConnection,
  sessionDb: DbConnection,
  cookie: string | undefined,
  binding: InternalInventoryBinding,
): Promise<Response> {
  if (!['GET', 'POST'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } })
  }
  if (request.method === 'POST' && !sameOriginMutation(request)) {
    return Response.json({ error: 'Origin ditolak' }, { status: 403, headers })
  }
  if (!cookie) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  }

  try {
    const body = request.method === 'POST' ? mutationSchema.parse(await readAuthJson(request, 2048)) : null
    const session = await resolveWorkspaceSession(sessionDb, cookie, binding.workspaceId)
    if (!session) {
      return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    }
    if (
      session.context.organizationId !== binding.organizationId ||
      session.context.applicationId !== binding.applicationId
    ) {
      return new Response(null, { status: 403, headers })
    }

    const member = await getActiveStaffMember(sessionDb, session.principal.staffId)
    if (!member || member.type !== 'human' || !canManageDeviceConnections(member)) {
      return Response.json({ error: 'Akses koneksi perangkat ditolak' }, { status: 403, headers })
    }

    await withWorkspaceTransaction(db, session.principal, binding.workspaceId, async (tx) => {
      await requireWorkspacePermission(tx, session.principal, binding.workspaceId, '/accounts', 'manage')
    })

    if (body?.action === 'assign') {
      const assigned = await assignAccountIdentityToDevice(sessionDb, binding.workspaceId, {
        deviceId: body.deviceId,
        identityUsername: body.identityUsername,
        slotNumber: body.slotNumber,
      })
      return Response.json(assigned, { headers })
    }

    if (body?.action === 'unassign') {
      const removed = await unassignAccountIdentityFromDevice(
        sessionDb,
        binding.workspaceId,
        body.identityUsername,
      )
      return Response.json(removed, { headers })
    }

    if (body?.action === 'assign_platform_account') {
      const assigned = await assignPlatformAccountToDevice(sessionDb, binding.workspaceId, {
        deviceId: body.deviceId,
        accountId: body.accountId,
        slotNumber: body.slotNumber,
      })
      return Response.json(assigned, { headers })
    }

    if (body?.action === 'unassign_platform_account') {
      const removed = await unassignPlatformAccountFromDevice(
        sessionDb,
        binding.workspaceId,
        body.accountId,
      )
      return Response.json(removed, { headers })
    }

    if (body?.action === 'queue_device_check') {
      const queued = await queueDeviceAccountCheck(sessionDb, binding.workspaceId, {
        deviceId: body.deviceId,
      })
      return Response.json(queued, { headers })
    }

    const data = await listWorkspaceDeviceAccountSlots(sessionDb, binding.workspaceId)
    return Response.json(data, { headers })
  } catch (error) {
    if (error instanceof WorkspaceConflictError) {
      return Response.json({ error: error.message }, { status: 409, headers })
    }
    if (error instanceof WorkspaceInputError || error instanceof z.ZodError) {
      return Response.json(
        { error: error instanceof WorkspaceInputError ? error.message : 'Input slot perangkat tidak valid' },
        { status: 400, headers },
      )
    }
    if (error instanceof WorkspaceAccessError) {
      return Response.json({ error: error.message }, { status: 403, headers })
    }
    return Response.json({ error: 'Pengelolaan slot perangkat tidak tersedia' }, { status: 400, headers })
  }
}
