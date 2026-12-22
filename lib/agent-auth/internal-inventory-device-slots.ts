import 'server-only'
import { and, eq, isNull, or } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import {
  accounts,
  devicePlatformAccountSlots,
  workspaceDeviceAccountSlots,
  workspaceDevices,
} from '@/db/schema'
import { recordAccountHistoryEvent } from '@/lib/api-accounts'
import { getActiveStaffMember } from '@/lib/api-team'
import { normalizeUsername } from '@/lib/auto-schedule'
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

function formatSlotDisplay(
  deviceName: string | null | undefined,
  slotNumber: number | null | undefined,
): string | null {
  const name = deviceName?.trim()
  if (!name || (slotNumber !== 1 && slotNumber !== 2)) return null
  return `${name} · Combo ${slotNumber}`
}

async function readPlatformAccountSlotDisplay(
  db: DbConnection,
  workspaceId: string,
  accountId: string,
): Promise<string | null> {
  const [direct] = await db
    .select({
      deviceName: workspaceDevices.name,
      slotNumber: devicePlatformAccountSlots.slotNumber,
    })
    .from(devicePlatformAccountSlots)
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.id, devicePlatformAccountSlots.deviceId),
        eq(workspaceDevices.workspaceId, devicePlatformAccountSlots.workspaceId),
      ),
    )
    .where(
      and(
        eq(devicePlatformAccountSlots.workspaceId, workspaceId),
        eq(devicePlatformAccountSlots.accountId, accountId),
      ),
    )
    .limit(1)
  if (direct) return formatSlotDisplay(direct.deviceName, direct.slotNumber)

  const [account] = await db
    .select({ username: accounts.username })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1)
  const normalizedIdentity = account ? normalizeUsername(account.username) : ''
  if (!normalizedIdentity) return null

  const [legacy] = await db
    .select({
      deviceName: workspaceDevices.name,
      slotNumber: workspaceDeviceAccountSlots.slotNumber,
    })
    .from(workspaceDeviceAccountSlots)
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.id, workspaceDeviceAccountSlots.deviceId),
        eq(workspaceDevices.workspaceId, workspaceDeviceAccountSlots.workspaceId),
      ),
    )
    .where(
      and(
        eq(workspaceDeviceAccountSlots.workspaceId, workspaceId),
        eq(workspaceDeviceAccountSlots.identityUsername, normalizedIdentity),
      ),
    )
    .limit(1)
  return legacy ? formatSlotDisplay(legacy.deviceName, legacy.slotNumber) : null
}

async function safeReadPlatformAccountSlotDisplay(
  db: DbConnection,
  workspaceId: string,
  accountId: string,
): Promise<string | null | undefined> {
  try {
    return await readPlatformAccountSlotDisplay(db, workspaceId, accountId)
  } catch (error) {
    console.error('Failed to snapshot previous device slot:', error)
    return undefined
  }
}

async function safeRecordPlatformAccountSlotHistory(
  db: DbConnection,
  workspaceId: string,
  accountId: string,
  oldValue: string | null | undefined,
  changedBy: string,
): Promise<void> {
  if (oldValue === undefined) return
  try {
    const newValue = await readPlatformAccountSlotDisplay(db, workspaceId, accountId)
    if (oldValue === newValue) return
    await recordAccountHistoryEvent(db, {
      accountId,
      field: 'deviceSlot',
      oldValue,
      newValue,
      changedBy,
    })
  } catch (error) {
    console.error('Failed to record deviceSlot history:', error)
  }
}

async function safeSnapshotIdentityAccountSlots(
  db: DbConnection,
  workspaceId: string,
  rawIdentityUsername: string,
): Promise<Map<string, string | null> | null> {
  try {
    const normalizedIdentity = normalizeUsername(rawIdentityUsername)
    if (!normalizedIdentity) return new Map()
    const rows = await db
      .select({ id: accounts.id, username: accounts.username })
      .from(accounts)
      .where(
        and(
          isNull(accounts.archivedAt),
          or(eq(accounts.workspaceId, workspaceId), isNull(accounts.workspaceId)),
        ),
      )
    const matching = rows.filter((row) => normalizeUsername(row.username) === normalizedIdentity)
    const snapshot = new Map<string, string | null>()
    for (const row of matching) {
      snapshot.set(row.id, await readPlatformAccountSlotDisplay(db, workspaceId, row.id))
    }
    return snapshot
  } catch (error) {
    console.error('Failed to snapshot identity device slots:', error)
    return null
  }
}

async function safeRecordIdentityAccountSlotsHistory(
  db: DbConnection,
  workspaceId: string,
  prevSnapshot: Map<string, string | null> | null,
  changedBy: string,
): Promise<void> {
  if (!prevSnapshot || prevSnapshot.size === 0) return
  try {
    for (const [accountId, oldValue] of prevSnapshot.entries()) {
      const newValue = await readPlatformAccountSlotDisplay(db, workspaceId, accountId)
      if (oldValue === newValue) continue
      await recordAccountHistoryEvent(db, {
        accountId,
        field: 'deviceSlot',
        oldValue,
        newValue,
        changedBy,
      })
    }
  } catch (error) {
    console.error('Failed to record identity deviceSlot history:', error)
  }
}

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
      const prevSlots = await safeSnapshotIdentityAccountSlots(
        sessionDb,
        binding.workspaceId,
        body.identityUsername,
      )
      const assigned = await assignAccountIdentityToDevice(sessionDb, binding.workspaceId, {
        deviceId: body.deviceId,
        identityUsername: body.identityUsername,
        slotNumber: body.slotNumber,
      })
      await safeRecordIdentityAccountSlotsHistory(
        sessionDb,
        binding.workspaceId,
        prevSlots,
        member.name,
      )
      return Response.json(assigned, { headers })
    }

    if (body?.action === 'unassign') {
      const prevSlots = await safeSnapshotIdentityAccountSlots(
        sessionDb,
        binding.workspaceId,
        body.identityUsername,
      )
      const removed = await unassignAccountIdentityFromDevice(
        sessionDb,
        binding.workspaceId,
        body.identityUsername,
      )
      await safeRecordIdentityAccountSlotsHistory(
        sessionDb,
        binding.workspaceId,
        prevSlots,
        member.name,
      )
      return Response.json(removed, { headers })
    }

    if (body?.action === 'assign_platform_account') {
      const prevSlot = await safeReadPlatformAccountSlotDisplay(
        sessionDb,
        binding.workspaceId,
        body.accountId,
      )
      const assigned = await assignPlatformAccountToDevice(sessionDb, binding.workspaceId, {
        deviceId: body.deviceId,
        accountId: body.accountId,
        slotNumber: body.slotNumber,
      })
      await safeRecordPlatformAccountSlotHistory(
        sessionDb,
        binding.workspaceId,
        body.accountId,
        prevSlot,
        member.name,
      )
      return Response.json(assigned, { headers })
    }

    if (body?.action === 'unassign_platform_account') {
      const prevSlot = await safeReadPlatformAccountSlotDisplay(
        sessionDb,
        binding.workspaceId,
        body.accountId,
      )
      const removed = await unassignPlatformAccountFromDevice(
        sessionDb,
        binding.workspaceId,
        body.accountId,
      )
      await safeRecordPlatformAccountSlotHistory(
        sessionDb,
        binding.workspaceId,
        body.accountId,
        prevSlot,
        member.name,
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
