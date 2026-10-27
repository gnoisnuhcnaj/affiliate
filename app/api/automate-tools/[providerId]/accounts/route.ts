import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listEngineAccounts } from '@/lib/api-automate-tools'

export const dynamic = 'force-dynamic'

/**
 * GET /api/engines/[providerId]/accounts?platform=threads — the accounts one
 * engine can post as.
 *
 * `editor`, not `admin`: linking an Akun to an engine is routine publishing
 * work, and requiring admin for it would make the picker unusable for the
 * people who actually run the queue.
 *
 * `force-dynamic` because a cached account list is exactly the staleness this
 * endpoint exists to remove — someone reconnected a channel on the engine and
 * needs to see it now, not after a revalidation window.
 *
 * The status codes are part of the contract: 503 for "not configured", 404 for
 * "no such engine", 400 for "this engine cannot post there", 502 for "the
 * engine is unreachable". None of them is a 200 with an empty list, because an
 * empty list reads as "this engine has no accounts" and sends an operator
 * re-linking everything by hand.
 */
export async function GET(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const auth = await requirePagePermission('/accounts', 'view')
  if (!auth.ok) return auth.response

  const { providerId } = await params
  const platform = new URL(request.url).searchParams.get('platform')?.trim() ?? ''

  try {
    const db = await getDbOrThrow()
    const result = await listEngineAccounts(db, providerId, platform, new URL(request.url).searchParams.get('connectionId') ?? undefined)

    switch (result.kind) {
      case 'ok':
        return NextResponse.json({ kind: 'ok', providerId: result.providerId, accounts: result.accounts })
      case 'unconfigured':
        return NextResponse.json(
          { kind: result.kind, error: 'Automate Tools belum dikonfigurasi' },
          { status: 503 },
        )
      case 'unknown_provider':
        return NextResponse.json({ kind: result.kind, error: 'Automate Tools tidak dikenal' }, { status: 404 })
      case 'platform_unsupported':
        return NextResponse.json(
          {
            kind: result.kind,
            platform: result.platform,
            error: `Automate Tools ini belum bisa memposting ke ${result.platform}`,
          },
          { status: 400 },
        )
      case 'engine_error':
        return NextResponse.json(
          { kind: result.kind, error: result.message, retryable: result.retryable },
          { status: 502 },
        )
    }
  } catch (error) {
    console.error('GET engine accounts failed:', error)
    return NextResponse.json({ error: 'Gagal memuat akun Automate Tools' }, { status: 500 })
  }
}
