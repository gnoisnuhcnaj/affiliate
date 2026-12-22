import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { archiveAccount } from '@/lib/api-accounts'

export const dynamic = 'force-dynamic'

/** POST /api/accounts/:id/archive — soft delete; history stays viewable. */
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

    const result = await archiveAccount(db, id, auth.member.name)
    if (result === 'not_found') return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST accounts/archive failed:', error)
    return NextResponse.json({ error: 'Failed to archive account' }, { status: 500 })
  }
}
