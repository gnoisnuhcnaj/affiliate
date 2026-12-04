import 'server-only'
import { nativeSessionSchema, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import { enforceNativeResources, type NativeResourceOwnership } from '@/connector/core/native-resource-policy'
import type { NativeCapabilities } from './native-user-runtime'
import type { NativeControlBinding } from './native-control-policy'

/** Builds delegated session ownership directly from the server-verified grant's device rows.
 * Full Mobile MCP catalog capabilities (filtered device inventory, recording on delegated devices,
 * cloud tools, and connector-sandboxed workspace files) are authorized for the active control grant
 * without per-command browser approval queues. Relative/workspace file enforcement is also
 * re-verified locally by the Windows connector before dispatch.
 */
export function delegatedSessionOwnership(input: {
  session: NativeMobileSession
  serials: readonly string[]
  platform: 'win32' | 'posix'
  cwd: string
}): NativeResourceOwnership {
  const devices = [...new Set(input.serials)].sort()
  if (devices.length === 0) throw new Error('Native device ownership requires a delegated device')
  return {
    ...nativeSessionSchema.parse(input.session),
    devices,
    hostInventory: true,
    cloudAccount: true,
    cloudAllocation: true,
    cloudDevices: [],
    recordingDevices: devices,
    extensions: [],
    files: [],
    allowWorkspaceFiles: true,
    cwd: input.cwd,
    platform: input.platform,
  }
}

/** Direct session-scoped capability authorizer for native Mobile MCP control.
 * Enforces delegated device ownership and workspace-sandboxed file policy directly from the
 * active OAuth grant's verified devices; no per-tap database consent rows are required.
 */
export function nativeControlCapabilities(binding: Pick<NativeControlBinding, 'platform' | 'cwd'>): NativeCapabilities {
  return async (_tx, input, now) => {
    const serials = [...new Set(input.devices.map(device => device.serial))].sort()
    const ownership = delegatedSessionOwnership({
      session: input.admission.session,
      serials,
      platform: binding.platform,
      cwd: binding.cwd,
    })
    await enforceNativeResources(input.admission.session, input.admission.command, ownership, async () => {}, now)
  }
}
