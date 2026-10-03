import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { listIntegrationMappings, recordConnectionStatuses } from '@/lib/api-auto-schedule'
import { syncAccountConnections } from '@/lib/account-connection'
import { getPostnifyClient, postnifyConfigured } from '@/lib/engines/postnify'

/**
 * POST /api/accounts/sync-postnify — verify every mapped Akun against the engine.
 *
 * Callable by hand on purpose: nothing in this app runs on a schedule yet, so a
 * sync that only a cron could trigger would never run. Whatever periodic runner
 * is chosen later can call this same endpoint without changing it.
 */
export async function POST() {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  if (!postnifyConfigured()) {
    return NextResponse.json(
      { error: 'POSTNIFY_API_KEY belum dikonfigurasi di server' },
      { status: 503 },
    )
  }
  const client = getPostnifyClient()
  if (!client) {
    return NextResponse.json({ error: 'Mesin posting tidak tersedia' }, { status: 503 })
  }

  try {
    const db = await getDbOrThrow()
    const mappings = await listIntegrationMappings(db)
    const results = await syncAccountConnections(mappings, {
      client,
      checkedAt: new Date().toISOString(),
    })
    // Status and time only — never the mapping. A failed check must not unlink
    // accounts, or one engine outage means re-linking everything by hand.
    await recordConnectionStatuses(db, results)
    return NextResponse.json({
      results,
      connected: results.filter((r) => r.status === 'connected').length,
      broken: results.filter((r) => r.status === 'broken').length,
    })
  } catch (error) {
    console.error('POST accounts/sync-postnify failed:', error)
    return NextResponse.json({ error: 'Failed to sync Postnify connections' }, { status: 500 })
  }
}
