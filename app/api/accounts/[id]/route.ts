import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { updateAccount, validateAccount, type AccountInput } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/accounts/:id — edit fields; the server diffs against the current
 * row and writes one Riwayat Akun entry per real change. Password semantics:
 * absent = unchanged, null = clear, non-empty string = replace (encrypted).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as AccountInput | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    // Partial update: platform/username may be omitted; other fields validated.
    const validationError = validateAccount(body, false)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    if (body.password !== undefined && !credentialsSecretConfigured()) {
      return NextResponse.json(
        { error: 'CREDENTIALS_SECRET belum dikonfigurasi di server' },
        { status: 503 },
      )
    }

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const result = await updateAccount(db, id, body)
    if (result === 'not_found') return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })
    if (result === 'duplicate') {
      return NextResponse.json({ error: 'Username sudah dipakai akun aktif lain di platform itu' }, { status: 409 })
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('PATCH accounts failed:', error)
    return NextResponse.json({ error: 'Failed to update account' }, { status: 500 })
  }
}
