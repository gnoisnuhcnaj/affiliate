import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse, revealAccountPassword } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * POST /api/accounts/:id/reveal — decrypt the live password. The typed name
 * (`revealedBy`) is mandatory and lands in the activity log with the event.
 */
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

    const password = await revealAccountPassword(db, id, revealedBy)
    if (password === null) {
      return NextResponse.json({ error: 'Akun tidak ditemukan atau belum punya password tersimpan' }, { status: 404 })
    }
    return NextResponse.json({ password })
  } catch (error) {
    console.error('POST accounts/reveal failed:', error)
    return NextResponse.json({ error: 'Failed to reveal password' }, { status: 500 })
  }
}
