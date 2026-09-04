import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { linkAccountToIntegration, unlinkAccountIntegration } from '@/lib/api-auto-schedule'

/**
 * PUT /api/accounts/[id]/postnify — link an Akun to the engine's own account.
 *
 * Without this there was no way to create the mapping at all: tiket 06 syncs
 * existing mappings but never establishes them, so the queue could only ever
 * report "Akun belum terhubung ke mesin posting".
 *
 * Deliberately separate from PATCH /api/accounts/[id]: the generic updater only
 * handles text fields, and widening it for one engine-specific column would
 * open every account field to the same path.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const { id } = await params
  const body = (await request.json().catch(() => null)) as { integrationId?: unknown } | null
  if (!body || typeof body.integrationId !== 'string' || !body.integrationId.trim()) {
    return NextResponse.json({ error: 'Integration id wajib diisi' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    await linkAccountToIntegration(db, id, body.integrationId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menghubungkan akun'
    const status = /tidak ditemukan/i.test(message) ? 404 : 400
    return NextResponse.json({ error: message }, { status })
  }
}

/** Detach the Akun from the engine. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole('editor')
  if (!auth.ok) return auth.response

  const { id } = await params
  try {
    const db = await getDbOrThrow()
    await unlinkAccountIntegration(db, id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal melepas akun' },
      { status: 500 },
    )
  }
}
