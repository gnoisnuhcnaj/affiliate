import 'server-only'
import { z } from 'zod'
import { CALIBRATION_PLATFORM_SCHEMA } from '@/connector/protocol/mobile-calibration'
import { mobileFlowKindSchema } from '@/connector/protocol/mobile-flow'
import type { DbConnection } from '@/db'
import { getActiveStaffMember } from '@/lib/api-team'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import {
  activateFlow,
  deactivateFlow,
  listBrokenFlows,
  listDeviceFlows,
  listProvenUploads,
  queueFlowTest,
  tryAllFlows,
  tryFlow,
} from '@/lib/mobile-flows'
import { canManageDeviceConnections } from '@/lib/pages'
import { listLastPhoneJobs } from '@/lib/phone-jobs'
import { requireWorkspacePermission } from '@/lib/workspaces/access'
import {
  WorkspaceAccessError,
  WorkspaceConflictError,
  WorkspaceInputError,
  WorkspaceNotFoundError,
} from '@/lib/workspaces/errors'
import { resolveWorkspaceSession } from '@/lib/workspaces/session'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import type { InternalInventoryBinding } from './internal-inventory-policy'

const headers = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
  'Referrer-Policy': 'no-referrer',
}

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const mutationSchema = z.union([
  z.strictObject({ action: z.enum(['test', 'activate', 'deactivate']), flowId: idSchema }),
  z.strictObject({
    action: z.literal('try'),
    deviceId: idSchema,
    platform: CALIBRATION_PLATFORM_SCHEMA,
    kind: mobileFlowKindSchema,
  }),
  z.strictObject({ action: z.literal('try_all'), deviceId: idSchema }),
])

/** Browser side of calibrated phone flows: follow progress, retest, and choose the live version. */
export async function handleInternalInventoryMobileFlows(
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
  if (!cookie) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })

  try {
    const body = request.method === 'POST' ? mutationSchema.parse(await readAuthJson(request, 2048)) : null
    const session = await resolveWorkspaceSession(sessionDb, cookie, binding.workspaceId)
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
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

    const { workspaceId } = binding
    if (body) {
      if (body.action === 'try_all') {
        return Response.json(await tryAllFlows(sessionDb, workspaceId, body.deviceId, member.name), { headers })
      }
      if (body.action === 'try') {
        const { deviceId, platform, kind } = body
        await tryFlow(sessionDb, { workspaceId, deviceId, platform, kind }, { actor: member.name })
      } else if (body.action === 'test') await queueFlowTest(sessionDb, workspaceId, body.flowId, member.name)
      else if (body.action === 'activate') await activateFlow(sessionDb, workspaceId, body.flowId, member.name)
      else await deactivateFlow(sessionDb, workspaceId, body.flowId)
      return Response.json({ ok: true }, { headers })
    }

    const deviceId = new URL(request.url).searchParams.get('deviceId')
    if (deviceId === null) {
      const [broken, proven, lastJobs] = await Promise.all([
        listBrokenFlows(sessionDb, workspaceId),
        listProvenUploads(sessionDb, workspaceId),
        listLastPhoneJobs(sessionDb, workspaceId),
      ])
      return Response.json({ broken, proven, lastJobs }, { headers })
    }
    return Response.json(
      { flows: await listDeviceFlows(sessionDb, workspaceId, idSchema.parse(deviceId)) },
      { headers },
    )
  } catch (error) {
    if (error instanceof WorkspaceConflictError) {
      return Response.json({ error: error.message }, { status: 409, headers })
    }
    if (error instanceof WorkspaceNotFoundError) {
      return Response.json({ error: error.message }, { status: 404, headers })
    }
    if (error instanceof WorkspaceAccessError) {
      return Response.json({ error: error.message }, { status: 403, headers })
    }
    if (error instanceof WorkspaceInputError || error instanceof z.ZodError) {
      const message = error instanceof WorkspaceInputError ? error.message : 'Permintaan tidak valid'
      return Response.json({ error: message }, { status: 400, headers })
    }
    return Response.json({ error: 'Alur HP sementara tidak tersedia' }, { status: 503, headers })
  }
}
