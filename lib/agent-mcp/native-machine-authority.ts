import 'server-only'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { nativeGrantAuthorizer, type NativeCapabilities } from './native-user-runtime'
import { nativeControlCapabilities } from './native-control-consent'
import { getNativeControlBinding, type NativeControlBinding } from './native-control-policy'
import { handleDurableNativeConnector } from './native-connector-runtime'

const principalSchema = z.strictObject({
  identityId: z.string().min(1).max(100), issuer: z.string().url(), subject: z.string().min(1),
  staffId: z.string().min(1).max(100), applicationId: z.string().min(1).max(100), realm: z.literal('staff'),
})

/** Server-only composition with separate pools. The connector credential authenticates against
 * machineDb; authorityDb has SELECT-only user/grant/device access and never leaves the server.
 * The outer authority transaction retains grant locks until the machine operation commits,
 * avoiding a check-then-release window between pool transactions.
 */
export async function handleAuthorizedNativeConnector(request: Request, options: {
  machineDb: DbConnection
  authorityDb: DbConnection
  origin: string
  binding?: Pick<NativeControlBinding, 'platform' | 'cwd'>
  capabilities?: NativeCapabilities
  leaseMs?: number
}): Promise<Response> {
  if (!/^Bearer wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/.test(request.headers.get('authorization') ?? '')) return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  if (options.machineDb === options.authorityDb) return Response.json({ error: 'native_authority_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  try {
    return await options.authorityDb.transaction(async transaction => {
      const authorityTx = transaction as DbConnection
      const capabilities: NativeCapabilities = options.capabilities ?? nativeControlCapabilities(options.binding ?? getNativeControlBinding())
      const authorize = nativeGrantAuthorizer(options.origin, capabilities)
      return handleDurableNativeConnector(request, {
        db: options.machineDb, leaseMs: options.leaseMs,
        authorize: async (_machineTx, admission, now) => {
          // admission was decrypted from the claimed DB job; request JSON cannot choose this user.
          const authority = z.object({ principal: principalSchema }).parse(admission.authority)
          await withWorkspaceTransaction(authorityTx, authority.principal, admission.session.workspaceId, tx => authorize(tx, admission, now))
        },
      })
    })
  } catch {
    return Response.json({ error: 'native_authority_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
