import 'server-only'
import type { DbConnection } from '@/db'
import { withScopedBridgeTransaction } from '@/lib/workspaces/bridge-auth'
import { createAuthenticatedNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { handleNativeConnectorRequest, type NativeConnectorScope } from './native-connector-http'

interface RuntimeOptions {
  /** Dedicated restricted pool; never the website owner's database connection. */
  db: DbConnection
  /** Recheck persisted native user/host/device/file consent inside each scoped transaction. */
  authorize: Parameters<typeof createAuthenticatedNativeDbOperations>[2]['authorize']
  leaseMs?: number
}

/** Internal machine handler backed by durable DB operations. No Next.js route is enabled here. */
export async function handleDurableNativeConnector(request: Request, options: RuntimeOptions): Promise<Response> {
  const credential = /^Bearer (wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!credential) return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  const operations = (scope: NativeConnectorScope) => createAuthenticatedNativeDbOperations(options.db, credential, {
    scope, authorize: options.authorize, leaseMs: options.leaseMs,
  })
  return handleNativeConnectorRequest(request, {
    verify: async () => {
      try {
        return await withScopedBridgeTransaction(options.db, credential, async (_tx, scope) => scope)
      } catch { return null }
    },
    registerCatalog: (scope, tools, digest) => operations(scope).registerCatalog(scope, tools, digest),
    poll: (scope, session) => operations(scope).poll(scope, session),
    checkpoint: (scope, proof) => operations(scope).checkpoint(scope, proof),
    complete: (scope, proof, result) => operations(scope).complete(scope, proof, result),
  })
}
