import 'server-only'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { workspaceDevices, workspaceLaunchJobs, workspaceMobileCommands } from '@/db/schema'
import { claimWorkspaceMobileCommand, checkpointWorkspaceMobileCommand, completeWorkspaceMobileCommand, expireWorkspaceMobileCommand } from './mobile-command-dispatch'
import type { compileMobileAcceptancePolicy } from './mobile-acceptance-policy'
import { readAuthJson } from '@/lib/auth/request-security'
import { redeemScopedBridgePairing, withScopedBridgeTransaction } from './bridge-auth'
import { reportWorkspaceBridgeDevices } from './bridge-inventory'
import { claimWorkspaceDeviceCheck, completeWorkspaceDeviceCheck, pollWorkspaceDeviceCheck, assertWorkspaceDeviceClaim } from './device-jobs'
import { WorkspaceAccessError, WorkspaceConflictError, WorkspaceInputError, WorkspaceNotFoundError } from './errors'
import { claimWorkspaceLaunch, checkpointWorkspaceLaunch, completeWorkspaceLaunch, expireWorkspaceLaunch, workspaceLaunchAuthority } from './launch-jobs'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const serial = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/)
const pair = z.object({ action: z.literal('pair'), bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/), code: z.string().regex(/^wpair_[A-Za-z0-9_-]{32}$/) }).strict()
const heartbeat = z.object({ action: z.literal('heartbeat'), devices: z.array(z.object({ serial, name: z.string().trim().min(1).max(100), state: z.enum(['device', 'offline', 'unauthorized']) }).strict()).max(32) }).strict()
const inventoryPayload = z.discriminatedUnion('action', [pair, heartbeat])
const payload = z.discriminatedUnion('action', [
  pair,
  heartbeat,
  z.object({ action: z.literal('claim'), jobId: id }).strict(),
  z.object({ action: z.literal('poll') }).strict(),
  z.object({ action: z.literal('check'), jobId: id, claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), fence: z.number().int().positive(), serial }).strict(),
  z.object({ action: z.literal('complete'), jobId: id, claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), fence: z.number().int().positive(), serial, outcome: z.enum(['observed', 'needs_action']), observedUsername: z.string().trim().min(1).max(100).optional() }).strict(),
])
const launchProof = { jobId: id, claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), fence: z.number().int().positive(), serial }
const launchPayload = z.discriminatedUnion('action', [
  pair, heartbeat,
  z.strictObject({ action: z.literal('poll_launch'), serial }),
  z.strictObject({ action: z.literal('check_launch'), ...launchProof }),
  z.strictObject({ action: z.literal('authorize_launch'), ...launchProof }),
  z.strictObject({ action: z.literal('complete_launch'), ...launchProof, outcome: z.enum(['foreground_verified', 'foreground_unverified']) }),
])
const mobilePayload = z.discriminatedUnion('action', [
  pair, heartbeat,
  z.strictObject({ action: z.literal('poll_mobile'), serial }),
  z.strictObject({ action: z.literal('check_mobile'), ...launchProof }),
  z.strictObject({ action: z.literal('authorize_mobile'), ...launchProof }),
  z.strictObject({ action: z.literal('complete_mobile'), ...launchProof, result: z.unknown() }),
])
type MobileMode = { mobileOrigin: string; policy: ReturnType<typeof compileMobileAcceptancePolicy> }
const headers = { 'Cache-Control': 'private, no-store' }

/** Internal HTTP transport, with a dedicated machine-role DB supplied by trusted server code.
 * Does not create a public endpoint or choose a pool from client input.
 */
export async function handleWorkspaceBridgeRequest(request: Request, machineDb: DbConnection, mode: 'full' | 'inventory' | { launchOrigin: string } | MobileMode = 'full') {
  const mobile = typeof mode === 'object' && 'mobileOrigin' in mode ? mode : undefined
  const launch = typeof mode === 'object' && 'launchOrigin' in mode ? mode : undefined
  const body = await readAuthJson(request, mobile ? 3 * 1024 * 1024 + 4096 : 16_384)
  const parsed = (mobile ? mobilePayload : mode === 'inventory' ? inventoryPayload : mode === 'full' ? payload : launchPayload).safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Payload bridge tidak valid' }, { status: 400, headers })
  const input = parsed.data
  const token = /^Bearer (wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (input.action !== 'pair' && !token) return NextResponse.json({ error: 'Credential bridge diperlukan' }, { status: 401, headers })
  try {
    if (input.action === 'pair') return NextResponse.json(await redeemScopedBridgePairing(machineDb, input.bridgeId, input.code), { headers })
    const result = await withScopedBridgeTransaction(machineDb, token!, async (tx, scope) => {
      if (input.action === 'heartbeat') return reportWorkspaceBridgeDevices(tx, scope, input.devices)
      if (mobile && input.action === 'poll_mobile') {
        const candidates = await tx.select({ id: workspaceMobileCommands.id, status: workspaceMobileCommands.status, operationId: workspaceMobileCommands.operationId }).from(workspaceMobileCommands)
          .innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.id, workspaceMobileCommands.deviceId), eq(workspaceDevices.bridgeId, scope.bridgeId), eq(workspaceDevices.serial, input.serial)))
          .where(and(eq(workspaceMobileCommands.workspaceId, scope.workspaceId), eq(workspaceMobileCommands.delegationId, mobile.policy.delegationId), eq(workspaceMobileCommands.bridgeGeneration, scope.generation), inArray(workspaceMobileCommands.operationId, mobile.policy.operationOrder)))
        const byOperation = new Map(candidates.map(candidate => [candidate.operationId, candidate]))
        for (const operationId of mobile.policy.operationOrder) {
          const candidate = byOperation.get(operationId)
          if (candidate?.status === 'completed') continue
          // Never jump over a missing, cancelled or uncertain prerequisite.
          if (!candidate || ['failed', 'cancelled', 'unknown'].includes(candidate.status)) return { job: null }
          if (candidate.status !== 'queued') {
            await expireWorkspaceMobileCommand(tx, scope, candidate.id)
            return { job: null }
          }
          return { job: await claimWorkspaceMobileCommand(tx, scope, candidate.id, input.serial, mobile.policy, mobile.mobileOrigin) }
        }
        return { job: null }
      }
      if (mobile && (input.action === 'check_mobile' || input.action === 'authorize_mobile')) {
        return checkpointWorkspaceMobileCommand(tx, scope, input, input.action === 'authorize_mobile', mobile.policy, mobile.mobileOrigin)
      }
      if (mobile && input.action === 'complete_mobile') return completeWorkspaceMobileCommand(tx, scope, input, input.result)
      if (input.action === 'poll_launch' && launch) {
        const candidates = await tx.select({ id: workspaceLaunchJobs.id, status: workspaceLaunchJobs.status }).from(workspaceLaunchJobs)
          .innerJoin(workspaceDevices, and(eq(workspaceDevices.workspaceId, scope.workspaceId), eq(workspaceDevices.id, workspaceLaunchJobs.deviceId), eq(workspaceDevices.bridgeId, scope.bridgeId), eq(workspaceDevices.serial, input.serial)))
          .where(and(eq(workspaceLaunchJobs.workspaceId, scope.workspaceId), eq(workspaceLaunchJobs.bridgeGeneration, scope.generation), inArray(workspaceLaunchJobs.status, ['queued', 'claimed', 'dispatch_authorized'])))
          .orderBy(asc(workspaceLaunchJobs.createdAt), asc(workspaceLaunchJobs.id)).limit(16)
        for (const candidate of candidates) {
          if (candidate.status !== 'queued') { await expireWorkspaceLaunch(tx, scope, candidate.id); continue }
          const job = await claimWorkspaceLaunch(tx, scope, candidate.id, workspaceLaunchAuthority(launch.launchOrigin))
          if (job) return { job }
        }
        return { job: null }
      }
      if ((input.action === 'check_launch' || input.action === 'authorize_launch') && launch) {
        return checkpointWorkspaceLaunch(tx, scope, input, input.action === 'authorize_launch', workspaceLaunchAuthority(launch.launchOrigin))
      }
      if (input.action === 'complete_launch' && launch) return completeWorkspaceLaunch(tx, scope, input, input.outcome)
      if (input.action === 'check') return assertWorkspaceDeviceClaim(tx, scope, input)
      if (input.action === 'poll') return { job: await pollWorkspaceDeviceCheck(tx, scope) }
      if (input.action === 'claim') return { job: await claimWorkspaceDeviceCheck(tx, scope, input.jobId) }
      if (input.action === 'complete') return completeWorkspaceDeviceCheck(tx, scope, input)
      throw new WorkspaceInputError('Aksi bridge tidak cocok dengan mode')
    })
    return NextResponse.json(result, { headers })
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return NextResponse.json({ error: error.message }, { status: 401, headers })
    if (error instanceof WorkspaceInputError) return NextResponse.json({ error: error.message }, { status: 400, headers })
    if (error instanceof WorkspaceNotFoundError) return NextResponse.json({ error: 'Job tidak ditemukan' }, { status: 404, headers })
    if (error instanceof WorkspaceConflictError) return NextResponse.json({ error: error.message }, { status: 409, headers })
    return NextResponse.json({ error: 'Bridge sementara tidak tersedia' }, { status: 503, headers })
  }
}
