import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { listIntegrationMappings, recordConnectionStatuses } from '@/lib/api-auto-schedule'
import { syncAccountConnections, type ConnectionSyncDeps } from '@/lib/account-connection'
import { getAutomateToolClient } from '@/lib/automate-tools/registry'
import { ensureLegacyBufferConnection, resolveBufferConnection } from '@/lib/buffer-connections'
import { createBufferClient } from '@/lib/automate-tools/buffer'

/**
 * POST /api/accounts/sync-postnify — verify every mapped Akun against the engine.
 *
 * Callable by hand on purpose: nothing in this app runs on a schedule yet, so a
 * sync that only a cron could trigger would never run. Whatever periodic runner
 * is chosen later can call this same endpoint without changing it.
 *
 * `?dryRun=1` computes the same result through the same call and writes NOTHING,
 * so an operator can see what a real sync WOULD do before it does it. That
 * matters because the check reads an Akun's username against the engine's handle
 * (ADR-0037), and a registry whose username is not really a platform handle will
 * legitimately come back mismatched — worth seeing in advance rather than
 * discovering after a deploy. Deliberately the same code path with the write
 * skipped, not a second implementation that could drift from the real one.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/accounts', 'edit')
  if (!auth.ok) return auth.response

  const dryRun = new URL(request.url).searchParams.get('dryRun') === '1'

  try {
    const db = await getDbOrThrow()
    // Resolved from the database first, so a key an admin replaced from the app
    // takes effect without a restart (ADR-0035).
    if (!dryRun) await ensureLegacyBufferConnection(db)
    const mappings = await listIntegrationMappings(db)
    const clientsByProvider: ConnectionSyncDeps['clientsByProvider'] = {}
    for (const providerId of new Set(mappings.filter((item) => item.integrationId).map((item) => item.providerId))) {
      if (providerId === 'buffer') continue
      const client = await getAutomateToolClient(db, providerId)
      if (client) clientsByProvider[providerId] = client
    }
    const checkedAt = new Date().toISOString()
    const results = await syncAccountConnections(mappings.filter((row) => row.providerId !== 'buffer'), { clientsByProvider, checkedAt })
    for (const connectionId of new Set(mappings.filter((row) => row.providerId === 'buffer').map((row) => row.bufferConnectionId))) {
      const group = mappings.filter((row) => row.providerId === 'buffer' && row.bufferConnectionId === connectionId)
      const credential = connectionId ? await resolveBufferConnection(db, connectionId, false, !dryRun) : null
      results.push(...await syncAccountConnections(group, { clientsByProvider: credential ? { buffer: createBufferClient({ apiKey: credential.secret, organizationId: credential.organizationId }) } : {}, checkedAt }))
    }
    // Status and time only — never the mapping. A failed check must not unlink
    // accounts, or one engine outage means re-linking everything by hand.
    if (!dryRun) await recordConnectionStatuses(db, results)
    const count = (status: string) => results.filter((r) => r.status === status).length
    return NextResponse.json({
      results,
      connected: count('connected'),
      broken: count('broken'),
      // Present even when zero: an operator reading the response should not
      // have to know that a missing key means "none".
      mismatch: count('mismatch'),
      dryRun,
    })
  } catch (error) {
    console.error('POST accounts/sync-postnify failed:', error)
    return NextResponse.json({ error: 'Failed to sync Postnify connections' }, { status: 500 })
  }
}
