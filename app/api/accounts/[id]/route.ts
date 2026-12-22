import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { hasPagePermission } from '@/lib/pages'
import { carriesCommissionPii, credentialsUnavailableResponse, updateAccount, validateAccount, type AccountInput } from '@/lib/api-accounts'
import { rebuildQueue } from '@/lib/api-auto-schedule'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/accounts/:id — edit fields; the server diffs against the current
 * row and writes one Riwayat Akun entry per real change. Password semantics:
 * absent = unchanged, null = clear, non-empty string = replace (encrypted).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = await requirePagePermission('/accounts', 'edit')
    if (!auth.ok) return auth.response

    const { id } = await params
    const body = (await request.json().catch(() => null)) as AccountInput | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    // Partial update: platform/username may be omitted; other fields validated.
    const validationError = validateAccount(body, false)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    if (body.password !== undefined && !credentialsSecretConfigured()) return credentialsUnavailableResponse()

    // Admin-only fields, refused outright for anyone else (2026-09-30). The
    // same refusal as the create route, from the same helper — an editor
    // editing a caption must not be able to write a KTP number by sending an
    // extra field.
    if (!hasPagePermission(auth.member, '/accounts', 'manage') && carriesCommissionPii(body)) {
      return NextResponse.json(
        { error: 'Hanya admin yang dapat mengisi data verifikasi komisi dan KTP' },
        { status: 403 },
      )
    }

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const result = await updateAccount(db, id, body, auth.member.name)
    if (result === 'not_found') return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })
    if (result === 'duplicate') {
      return NextResponse.json({ error: 'Username sudah dipakai akun aktif lain di platform itu' }, { status: 409 })
    }
    if (result === 'bad_pic') {
      return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
    }
    if (body.groupName !== undefined || body.username !== undefined) {
      try {
        await rebuildQueue(db)
      } catch (error) {
        console.error('queue rebuild after account update failed:', error)
      }
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('PATCH accounts failed:', error)
    return NextResponse.json({ error: 'Failed to update account' }, { status: 500 })
  }
}
