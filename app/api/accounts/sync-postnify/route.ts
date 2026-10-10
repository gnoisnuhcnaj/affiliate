import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { listIntegrationMappings, recordConnectionStatuses } from '@/lib/api-auto-schedule'
import { syncAccountConnections, type ConnectionSyncDeps } from '@/lib/account-connection'
import { DEFAULT_PROVIDER_ID, getAutomateToolClient } from '@/lib/automate-tools/registry'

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
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const dryRun = new URL(request.url).searchParams.get('dryRun') === '1'

  try {
    const db = await getDbOrThrow()
    // Resolved from the database first, so a key an admin replaced from the app
    // takes effect without a restart (ADR-0035).
    const client = await getAutomateToolClient(db)
    if (!client) {
      return NextResponse.json({ error: 'Automate Tools belum dikonfigurasi' }, { status: 503 })
    }
    const mappings = await listIntegrationMappings(db)
    // One client per provider the mappings actually reference, so a second
    // engine's rows are checked against that engine rather than this one
    // (ADR-0035). With one provider today this is exactly the old behaviour.
    const clientsByProvider: ConnectionSyncDeps['clientsByProvider'] = {
      // Non-null: the guard above already returned 503 if there was no client.
      [DEFAULT_PROVIDER_ID]: client,
    }
    const results = await syncAccountConnections(mappings, {
      clientsByProvider,
      checkedAt: new Date().toISOString(),
    })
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
