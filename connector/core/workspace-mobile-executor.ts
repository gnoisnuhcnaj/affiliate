import { createHash } from 'node:crypto'
import { z } from 'zod'
import { prepareWorkspaceMobileCommand } from '../protocol/workspace-mobile-command'
import { executeMobileCommand, type MobileCommandResult } from './mobile-command'
import type { CommandStore } from './command-store'
import type { MobileMcpReadOnly } from './mobile-mcp'
import type { DeviceJobStore } from './verify-job'
import { workspaceLaunchClaimSchema } from './workspace-launch'

export const workspaceMobileClaimSchema = workspaceLaunchClaimSchema.extend({ command: z.unknown(), digest: z.string().regex(/^[a-f0-9]{64}$/) })
type Proof = Readonly<z.infer<typeof workspaceLaunchClaimSchema>>

/** Internal executor. The transport must provide live checkpoints and persist completion before acknowledging. */
export async function executeWorkspaceMobileClaim(input: unknown, deps: {
  selectedSerial: string
  selectedDeviceId: string
  store: CommandStore
  deviceStore: Pick<DeviceJobStore, 'lockDevice'>
  mcp: Pick<MobileMcpReadOnly, 'invokeTool'>
  check: (proof: Proof) => Promise<void>
  authorizeDispatch: (proof: Proof) => Promise<void>
  acknowledge: (proof: Proof, result: MobileCommandResult) => Promise<void>
  signal?: AbortSignal
  now?: () => number
}) {
  const { command: raw, digest, ...fields } = workspaceMobileClaimSchema.parse(input)
  const proof = Object.freeze(fields)
  const command = prepareWorkspaceMobileCommand(raw)
  if (proof.serial !== deps.selectedSerial || command.deviceId !== deps.selectedDeviceId || command.digest !== digest) throw new Error('Staging command target or digest mismatch')
  const now = deps.now ?? Date.now
  const deadline = Date.parse(proof.expiresAt)
  const remaining = deadline - now()
  if (remaining <= 0 || !Number.isFinite(remaining)) throw new Error('Staging claim expired')
  const timeout = AbortSignal.timeout(Math.min(remaining, 120_000))
  const signal = deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout
  const ensureLive = () => {
    signal.throwIfAborted()
    if (now() >= deadline) throw new Error('Staging claim expired')
  }
  const authorize = async () => { ensureLive(); await deps.check(proof); ensureLive() }
  ensureLive()
  const release = await deps.deviceStore.lockDevice(proof.serial)
  const id = `workspace-mobile:${proof.jobId}`
  const fingerprint = createHash('sha256').update(JSON.stringify([proof, command.operationId, digest])).digest('hex')
  let uncertain = true
  try {
    const prior = await deps.store.read(id)
    if (prior) {
      if (prior.fingerprint !== fingerprint || prior.status !== 'acknowledged') throw new Error('Previous staging command uncertain; no replay')
      uncertain = false
      return { status: 'acknowledged' as const }
    }
    uncertain = false
    await authorize()
    uncertain = true
    await deps.store.save(id, { version: 1, fingerprint, status: 'started' })
    let dispatchAttempted = false, dispatchAuthorized = false
    const result = await executeMobileCommand(command.tool, command.arguments, {
      id, fingerprint, scope: { serial: proof.serial, authorize }, signal, store: deps.store,
      invoke: async (name, args, scope, invocationSignal) => {
        let stepAuthorized = false
        const value = await deps.mcp.invokeTool(name, args, {
          ...scope, authorizeDispatch: async () => {
            if (stepAuthorized) throw new Error('Dispatch checkpoint repeated')
            ensureLive()
            if (!dispatchAttempted) {
              dispatchAttempted = true
              await deps.authorizeDispatch(proof)
              dispatchAuthorized = true
            } else {
              if (!dispatchAuthorized) throw new Error('Dispatch authorization uncertain')
              await deps.check(proof)
            }
            ensureLive()
            stepAuthorized = true
          },
        }, invocationSignal)
        if (!stepAuthorized) throw new Error('Missing staging dispatch checkpoint')
        return value
      },
    })
    ensureLive()
    await deps.acknowledge(proof, result)
    await deps.store.save(id, { version: 1, fingerprint, status: 'acknowledged' })
    uncertain = false
    return { status: 'acknowledged' as const }
  } finally { if (!uncertain) await release() }
}
