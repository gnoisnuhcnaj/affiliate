import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { listAccountHistory } from '@/lib/api-accounts'
import { requirePagePermission } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

/**
 * GET /api/accounts/:id/history — Riwayat Akun, newest first, merged with
 * password reveal audit events from `activity_log`. Encrypted password values
 * NEVER leave the server: each side becomes a boolean so the UI can offer the
 * confirmed-reveal flow without holding ciphertext.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requirePagePermission('/accounts', 'view')
    if (!gate.ok) return gate.response

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const history = await listAccountHistory(db, id)
    return NextResponse.json({ history })
  } catch (error) {
    console.error('GET accounts/history failed:', error)
    return NextResponse.json({ error: 'Failed to fetch account history' }, { status: 500 })
  }
}
