import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listEngines } from '@/lib/api-automate-tools'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * GET /api/engines — the providers this deployment can publish through.
 *
 * Read by every role, because the linking picker has to know which engines
 * exist before an editor can use one. The response carries `source` (app or
 * env) and never any key material: an editor can see WHY the dropdown is empty
 * without being able to read the credential that fills it.
 *
 * `credentialsConfigured` rides along because it decides whether the admin form
 * is usable at all — a missing CREDENTIALS_SECRET is a fact about the server
 * the UI should state, not discover by failing a save.
 */
export async function GET() {
  const denied = await requirePagePermission('/accounts', 'view')
  if (!denied.ok) return denied.response

  try {
    const db = await getDbOrThrow()
    return NextResponse.json({
      engines: await listEngines(db),
      credentialsConfigured: credentialsSecretConfigured(),
    })
  } catch (error) {
    console.error('GET engines failed:', error)
    return NextResponse.json({ error: 'Gagal memuat Automate Tools' }, { status: 500 })
  }
}
