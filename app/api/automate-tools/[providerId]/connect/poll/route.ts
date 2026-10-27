import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { pollDeviceConnect } from '@/lib/api-automate-tools'

export const dynamic = 'force-dynamic'

/**
 * POST /api/automate-tools/[providerId]/connect/poll — ask whether a human approved.
 *
 * Called repeatedly by the open dialog, so the status codes are the contract:
 * `pending` (200) means keep waiting, and EVERY other outcome is terminal and
 * means the code is spent. The UI relies on that split to decide between
 * "poll again" and "start a new code" — collapsing them would either abandon a
 * working authorisation or poll forever on a dead one.
 *
 * `expired` is 410 and `denied` is 400 precisely so the client can tell them
 * apart from a transport problem (502), which IS worth retrying.
 */
export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response

  const { providerId } = await params
  const body = (await request.json().catch(() => null)) as
    | { deviceCode?: unknown; accountName?: unknown }
    | null
  const deviceCode = typeof body?.deviceCode === 'string' ? body.deviceCode.trim() : ''
  if (!deviceCode) return NextResponse.json({ error: 'deviceCode wajib diisi' }, { status: 400 })
  // Optional: a client that predates the field still completes the grant. Storing
  // the key is the irreversible part, and refusing it over a missing label would
  // leave the operator with no way forward at all.
  const accountName = typeof body?.accountName === 'string' ? body.accountName : undefined

  try {
    const db = await getDbOrThrow()
    const result = await pollDeviceConnect(db, providerId, deviceCode, auth.member.username, accountName)

    switch (result.kind) {
      case 'pending':
      case 'granted':
        // `granted` never carries the secret — it was stored, not returned.
        return NextResponse.json({ kind: result.kind, providerId: result.providerId })
      case 'expired':
        return NextResponse.json(
          { kind: 'expired', providerId, error: 'Kode otorisasi sudah kedaluwarsa — mulai ulang' },
          { status: 410 },
        )
      case 'denied':
        return NextResponse.json({ kind: 'denied', providerId, error: result.error }, { status: 400 })
      case 'unsupported':
        return NextResponse.json(
          { kind: 'unsupported', providerId, error: 'Tool ini tidak mendukung sambungan dari aplikasi' },
          { status: 404 },
        )
      case 'unknown_provider':
        return NextResponse.json(
          { kind: 'unknown_provider', providerId, error: 'Automate Tools tidak dikenal' },
          { status: 404 },
        )
      case 'credentials_unavailable':
        return NextResponse.json(
          { kind: 'credentials_unavailable', error: 'CREDENTIALS_SECRET belum dikonfigurasi di server' },
          { status: 503 },
        )
      case 'engine_error':
        return NextResponse.json(
          { kind: 'engine_error', providerId, error: result.message, retryable: result.retryable },
          { status: 502 },
        )
    }
  } catch (error) {
    console.error('POST automate-tools connect poll failed:', error)
    return NextResponse.json({ error: 'Gagal memeriksa otorisasi' }, { status: 500 })
  }
}