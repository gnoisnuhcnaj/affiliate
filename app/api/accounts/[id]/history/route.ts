import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accountHistory } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

/**
 * GET /api/accounts/:id/history — Riwayat Akun, oldest first. Encrypted
 * password values NEVER leave the server: each side becomes a boolean so the
 * UI can offer the confirmed-reveal flow without holding ciphertext.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requirePagePermission('/accounts', 'view')
    if (!gate.ok) return gate.response

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const rows = await db
      .select()
      .from(accountHistory)
      .where(eq(accountHistory.accountId, id))
      .orderBy(asc(accountHistory.changedAt))

    return NextResponse.json({
      history: rows.map((r) => ({
        id: r.id,
        field: r.field,
        oldValue: r.field === 'password' ? null : r.oldValue,
        newValue: r.field === 'password' ? null : r.newValue,
        hadOldValue: r.oldValue !== null,
        hadNewValue: r.newValue !== null,
        changedAt: r.changedAt,
      })),
    })
  } catch (error) {
    console.error('GET accounts/history failed:', error)
    return NextResponse.json({ error: 'Failed to fetch account history' }, { status: 500 })
  }
}
