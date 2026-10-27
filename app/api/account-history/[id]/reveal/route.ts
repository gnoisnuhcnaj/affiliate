import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse, revealHistoryValue } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/** POST /api/account-history/:id/reveal — decrypt one historical password pair. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/accounts', 'manage')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as { revealedBy?: string } | null
    const revealedBy = body?.revealedBy?.trim()
    if (!revealedBy) {
      return NextResponse.json({ error: 'Ketik namamu untuk konfirmasi membuka password' }, { status: 400 })
    }
    if (!credentialsSecretConfigured()) return credentialsUnavailableResponse()

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const value = await revealHistoryValue(db, id, revealedBy)
    if (!value) {
      return NextResponse.json({ error: 'Entri riwayat tidak ditemukan' }, { status: 404 })
    }
    return NextResponse.json(value)
  } catch (error) {
    console.error('POST account-history/reveal failed:', error)
    return NextResponse.json({ error: 'Failed to reveal history value' }, { status: 500 })
  }
}
