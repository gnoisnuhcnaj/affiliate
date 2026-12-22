import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse, revealHistoryValue } from '@/lib/api-accounts'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

/**
 * POST /api/account-history/:id/reveal — decrypt one historical password pair.
 * Audit attribution always uses the authenticated session member, never
 * untrusted request body fields.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: NO_STORE_HEADERS })
    }
    const auth = await requirePagePermission('/accounts', 'manage')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as { revealedBy?: string } | null
    const confirmation = body?.revealedBy?.trim()
    if (!confirmation) {
      return NextResponse.json(
        { error: 'Ketik namamu untuk konfirmasi membuka password' },
        { status: 400, headers: NO_STORE_HEADERS },
      )
    }
    if (!credentialsSecretConfigured()) {
      const unavailable = credentialsUnavailableResponse()
      unavailable.headers.set('Cache-Control', NO_STORE_HEADERS['Cache-Control'])
      unavailable.headers.set('Vary', NO_STORE_HEADERS.Vary)
      return unavailable
    }

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const actorName = auth.member.name.trim() || auth.member.id
    const authoritativeActor = `${actorName} (${auth.member.id})`
    const value = await revealHistoryValue(db, id, authoritativeActor)
    if (!value) {
      return NextResponse.json({ error: 'Entri riwayat tidak ditemukan' }, { status: 404, headers: NO_STORE_HEADERS })
    }
    return NextResponse.json(value, { headers: NO_STORE_HEADERS })
  } catch (error) {
    console.error('POST account-history/reveal failed:', error)
    return NextResponse.json(
      { error: 'Gagal membuka riwayat password akun' },
      { status: 500, headers: NO_STORE_HEADERS },
    )
  }
}
