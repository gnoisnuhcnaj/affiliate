import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse } from '@/lib/api-accounts'
import { removeEngineKey, setEngineKey } from '@/lib/api-automate-tools'
import { logActivity } from '@/lib/activity-log'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * PUT /api/engines/[providerId] — store an API key for one engine.
 *
 * Admin only: a key is a credential, and handing it to anyone who can edit an
 * Akun would make the role boundary meaningless.
 *
 * This is the endpoint that retires the "edit .env and restart" chore. An
 * expired key used to need shell access to the host; now whoever can see the
 * Auto Schedule page can replace it.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const auth = await requireRole('admin')
  if (!auth.ok) return auth.response

  // Checked BEFORE the body and before the db: without this secret the value
  // cannot be stored at all, and saying so plainly beats a failed encrypt.
  if (!credentialsSecretConfigured()) return credentialsUnavailableResponse()

  const { providerId } = await params
  const body = (await request.json().catch(() => null)) as { apiKey?: unknown } | null
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  if (!apiKey) return NextResponse.json({ error: 'API key wajib diisi' }, { status: 400 })

  try {
    const db = await getDbOrThrow()
    await setEngineKey(db, providerId, apiKey)
    // The event, never the value — the same rule the password reveal follows.
    await logActivity(db, 'engine_api_key_updated', { providerId, by: auth.member.username })
    return NextResponse.json({ ok: true, providerId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan API key'
    const status = /tidak dikenal/i.test(message) ? 404 : 500
    return NextResponse.json({ error: message }, { status })
  }
}

/**
 * DELETE /api/engines/[providerId] — forget the stored key.
 *
 * A fall back to the environment, not a switch-off: a deployment that still
 * has the key in `.env` keeps working, which is the same reason the read path
 * falls through rather than failing.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const auth = await requireRole('admin')
  if (!auth.ok) return auth.response

  const { providerId } = await params
  try {
    const db = await getDbOrThrow()
    await removeEngineKey(db, providerId)
    await logActivity(db, 'engine_api_key_cleared', { providerId, by: auth.member.username })
    return NextResponse.json({ ok: true, providerId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus API key'
    const status = /tidak dikenal/i.test(message) ? 404 : 500
    return NextResponse.json({ error: message }, { status })
  }
}
