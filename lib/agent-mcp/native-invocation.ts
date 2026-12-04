import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'

const bindingSchema = z.strictObject({
  workspaceId: z.string().min(1).max(100),
  identityId: z.string().min(1).max(100),
  delegationId: z.string().min(1).max(100),
  connectorSessionId: z.string().min(1).max(100),
  clientSessionId: z.string().min(1).max(256),
})
export type NativeInvocationBinding = z.infer<typeof bindingSchema>

/** clientSessionId must come from authenticated server session resolution, not a raw header.
 * JSON-RPC IDs can be reused after a client restart, so they are never globally unique alone.
 * Tool arguments deliberately do not enter this identity: the DB rejects changed input for it.
 */
export function nativeInvocationId(binding: NativeInvocationBinding, requestId: string | number): string {
  const scope = bindingSchema.parse(binding)
  if (typeof requestId === 'number' ? !Number.isSafeInteger(requestId) : typeof requestId !== 'string' || requestId.length < 1 || requestId.length > 256) throw new Error('Stable JSON-RPC request ID required')
  const input = [scope.workspaceId, scope.identityId, scope.delegationId, scope.connectorSessionId, scope.clientSessionId, typeof requestId, requestId]
  return `native_${createHash('sha256').update(JSON.stringify(input)).digest('hex')}`
}
