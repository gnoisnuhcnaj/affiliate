import path from 'node:path'
import { z } from 'zod'
import { nativeCommandResources, nativeFileIdentity } from '../protocol/native-resources'
import { nativeValueDigest, assertNativeSession, nativeSessionSchema, type NativeMobileSession, type NativeMobileClaim } from '../protocol/native-mobile-session'

export const nativeResourceOwnershipSchema = nativeSessionSchema.extend({
  devices: z.array(z.string().min(1)),
  hostInventory: z.boolean(),
  cloudAccount: z.boolean(),
  cloudAllocation: z.boolean(),
  cloudDevices: z.array(z.string().min(1)),
  recordingDevices: z.array(z.string().min(1)),
  extensions: z.array(z.string().min(1)),
  files: z.array(z.strictObject({ mode: z.enum(['read', 'write']), path: z.string().min(1) })),
  allowWorkspaceFiles: z.boolean().optional(),
  cwd: z.string().min(1), platform: z.enum(['win32', 'posix']),
})
export type NativeResourceOwnership = z.infer<typeof nativeResourceOwnershipSchema>
export type VerifyNativeFile = (file: { mode: 'read' | 'write'; path: string }, identity: string) => Promise<void>

/** Adapter for the runner checkpoint. Resolve ownership afresh for this exact claim; a catalog
 * entry or native request cannot supply its own permissions. Filesystem verifier is host-local.
 */
export function createNativeResourceAuthorizer(options: {
  resolve(claim: NativeMobileClaim, signal: AbortSignal): Promise<NativeResourceOwnership>
  verifyFile: VerifyNativeFile
  now?: () => number
}) {
  return async (claim: NativeMobileClaim, signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted()
    const selected = structuredClone(claim)
    const ownership = await options.resolve(structuredClone(selected), signal)
    signal.throwIfAborted()
    await enforceNativeResources(selected.session, selected.command, ownership, options.verifyFile, (options.now ?? Date.now)())
    signal.throwIfAborted()
    if (nativeValueDigest(selected.command) !== selected.digest) throw new Error('Native resource command digest mismatch')
  }
}

/** Ownership MUST come from fresh trusted server/host records, never native arguments or
 * a caller's self-declared capabilities. Exact consent and per-call authority are separate.
 * The file verifier must check real filesystem/reparse ownership at the connector before dispatch.
 */
export async function enforceNativeResources(
  session: NativeMobileSession,
  command: { name: string; arguments: Record<string, unknown> },
  input: NativeResourceOwnership,
  verifyFile: VerifyNativeFile,
  now = Date.now(),
): Promise<void> {
  const ownership = nativeResourceOwnershipSchema.parse(input)
  const { devices, hostInventory, cloudAccount, cloudAllocation, cloudDevices, recordingDevices, extensions, files, allowWorkspaceFiles, cwd, platform, ...bound } = ownership
  assertNativeSession(bound, nativeSessionSchema.parse(session), now)
  const resources = nativeCommandResources(command.name, structuredClone(command.arguments))
  const fileChecks: Array<{ file: { mode: 'read' | 'write'; path: string }; identity: string }> = []
  for (const resource of resources) {
    switch (resource.kind) {
      case 'device':
        if (!devices.includes(resource.device) && !cloudDevices.includes(resource.device)) throw new Error('Native device outside resource ownership')
        if (cloudDevices.includes(resource.device) && !cloudAccount) throw new Error('Native cloud account consent required')
        break
      case 'host-inventory':
        // Native inventory is not filtered; this permission grants visibility to this host inventory.
        if (!hostInventory) throw new Error('Native host inventory consent required')
        break
      case 'cloud-account':
        if (!cloudAccount) throw new Error('Native cloud account consent required')
        break
      case 'cloud-allocation':
        if (!cloudAccount || !cloudAllocation) throw new Error('Native cloud allocation consent required')
        break
      case 'cloud-release':
        if (!cloudAccount || (!cloudAllocation && !cloudDevices.includes(resource.device))) throw new Error('Native cloud reservation outside resource ownership')
        break
      case 'recording':
        if (!recordingDevices.includes(resource.device)) throw new Error('Native recording resource consent required')
        break
      case 'native-extension':
        if (!extensions.includes(resource.tool)) throw new Error('Native extension requires reviewed resource authorization')
        break
      case 'file': {
        const identity = nativeFileIdentity(resource.path, cwd, platform)
        if (allowWorkspaceFiles === true) {
          const root = nativeFileIdentity(cwd, cwd, platform)
          const api = platform === 'win32' ? path.win32 : path.posix
          const relative = api.relative(root, identity)
          if (!relative || relative === '..' || relative.startsWith(`..${api.sep}`) || api.isAbsolute(relative)) {
            throw new Error('Native file outside workspace root')
          }
        } else if (!files.some(file => file.mode === resource.mode && nativeFileIdentity(file.path, cwd, platform) === identity)) {
          throw new Error('Native file outside resource ownership')
        }
        fileChecks.push({ file: { mode: resource.mode, path: resource.path }, identity })
        break
      }
    }
  }
  // Validate all nested resources first, then perform filesystem observations. No tool is executed.
  for (const { file, identity } of fileChecks) await verifyFile(file, identity)
}
