import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { revealHistoryValue } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/** POST /api/account-history/:id/reveal — decrypt one historical password pair. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { revealedBy?: string } | null
    const revealedBy = body?.revealedBy?.trim()
    if (!revealedBy) {
      return NextResponse.json({ error: 'Ketik namamu untuk konfirmasi membuka password' }, { status: 400 })
    }
    if (!credentialsSecretConfigured()) {
      return NextResponse.json(
        { error: 'CREDENTIALS_SECRET belum dikonfigurasi di server' },
        { status: 503 },
      )
    }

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
