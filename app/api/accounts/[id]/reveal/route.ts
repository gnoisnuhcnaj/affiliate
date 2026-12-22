import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse, revealAccountPassword } from '@/lib/api-accounts'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

/**
 * POST /api/accounts/:id/reveal — decrypt the live password. The caller must
 * type a confirmation prompt, while audit attribution always uses the
 * authoritative authenticated session member (never untrusted body fields).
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
    const password = await revealAccountPassword(db, id, authoritativeActor)
    if (password === null) {
      return NextResponse.json(
        { error: 'Akun tidak ditemukan atau belum punya password tersimpan' },
        { status: 404, headers: NO_STORE_HEADERS },
      )
    }
    return NextResponse.json({ password }, { headers: NO_STORE_HEADERS })
  } catch (error) {
    console.error('POST accounts/reveal failed:', error)
    return NextResponse.json({ error: 'Gagal membuka password akun' }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
