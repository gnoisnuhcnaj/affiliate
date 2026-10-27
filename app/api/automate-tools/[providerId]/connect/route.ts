import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { startDeviceConnect } from '@/lib/api-automate-tools'

export const dynamic = 'force-dynamic'

/**
 * POST /api/automate-tools/[providerId]/connect — begin an in-app authorisation.
 *
 * Returns a code for a human to approve plus the `deviceCode` the client needs
 * in order to poll. The deviceCode is deliberately NOT stored here (ADR-0036):
 * the client keeps it and sends it back to /connect/poll, so the server holds no
 * pending grant that could expire, be swept, or be stolen by a second admin's
 * click.
 *
 * Never returns the token. Only this route's poll endpoint can produce one, and
 * it stores it without handing it back — the same rule the paste-a-key path
 * follows (ADR-0035: no route ever returns the key).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  // Admin only: this authorises the whole deployment's tool access.
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response

  const { providerId } = await params

  try {
    const db = await getDbOrThrow()
    const result = await startDeviceConnect(db, providerId)

    switch (result.kind) {
      case 'ready':
        return NextResponse.json({
          kind: 'ready',
          providerId: result.providerId,
          deviceCode: result.start.deviceCode,
          userCode: result.start.userCode,
          verificationUri: result.start.verificationUri,
          expiresInSeconds: result.start.expiresInSeconds,
          intervalSeconds: result.start.intervalSeconds,
        })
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
          {
            kind: 'engine_error',
            providerId,
            error: result.message,
            retryable: result.retryable,
          },
          { status: 502 },
        )
    }
  } catch (error) {
    console.error('POST automate-tools connect failed:', error)
    return NextResponse.json({ error: 'Gagal memulai sambungan' }, { status: 500 })
  }
}