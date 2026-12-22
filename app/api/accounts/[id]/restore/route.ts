import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { restoreAccount } from '@/lib/api-accounts'

export const dynamic = 'force-dynamic'

/** POST /api/accounts/:id/restore — un-archive; refused when the login clashes. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = await requirePagePermission('/accounts', 'manage')
    if (!auth.ok) return auth.response

    const { id } = await params
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const result = await restoreAccount(db, id, auth.member.name)
    if (result === 'not_found') return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })
    if (result === 'conflict') {
      return NextResponse.json(
        { error: 'Username sudah dipakai akun aktif lain di platform itu' },
        { status: 409 },
      )
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST accounts/restore failed:', error)
    return NextResponse.json({ error: 'Failed to restore account' }, { status: 500 })
  }
}
