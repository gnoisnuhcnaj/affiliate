import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { credentialsUnavailableResponse } from '@/lib/api-accounts'
import { removeEngineKey, setEngineAccountName, setEngineKey } from '@/lib/api-automate-tools'
import { logActivity } from '@/lib/activity-log'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { BufferConnectionConflict } from '@/lib/buffer-connection'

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
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response

  // Checked BEFORE the body and before the db: without this secret the value
  // cannot be stored at all, and saying so plainly beats a failed encrypt.
  if (!credentialsSecretConfigured()) return credentialsUnavailableResponse()

  const { providerId } = await params
  const body = (await request.json().catch(() => null)) as { apiKey?: unknown; organizationId?: unknown; expectedRevision?: unknown } | null
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
  if (!apiKey) return NextResponse.json({ error: 'API key wajib diisi' }, { status: 400 })

  try {
    const db = await getDbOrThrow()
    if (providerId === 'buffer') {
      return NextResponse.json({ error: 'Gunakan endpoint koneksi Buffer untuk menambah atau merotasi key per organisasi' }, { status: 409 })
    } else {
      await setEngineKey(db, providerId, apiKey)
    }
    // The event, never the value — the same rule the password reveal follows.
    await logActivity(db, 'engine_api_key_updated', { providerId, by: auth.member.username })
    return NextResponse.json({ ok: true, providerId })
  } catch (error) {
    if (providerId === 'buffer') return NextResponse.json({ error: error instanceof BufferConnectionConflict ? error.message : 'Koneksi Buffer tidak dapat disimpan — periksa API key, organisasi, dan izin' }, { status: error instanceof BufferConnectionConflict ? 409 : 502, headers: { 'Cache-Control': 'no-store' } })
    const message = error instanceof Error ? error.message : 'Gagal menyimpan API key'
    const status = /tidak dikenal/i.test(message) ? 404 : 500
    return NextResponse.json({ error: message }, { status })
  }
}

/**
 * PATCH /api/engines/[providerId] — name the operator's account on this tool.
 *
 * Admin only, like the credential routes: it names WHO the deployment's tool
 * access belongs to, which is the same kind of fact as the key.
 *
 * Deliberately NOT gated on `CREDENTIALS_SECRET`. That secret guards secrets;
 * this is a label, stored unencrypted on purpose so that — more to the point —
 * it SURVIVES the key being cleared. An account does not stop existing when its
 * key does.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response

  const { providerId } = await params
  const body = (await request.json().catch(() => null)) as { accountName?: unknown } | null
  if (typeof body?.accountName !== 'string') {
    return NextResponse.json({ error: 'accountName wajib diisi' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    if (providerId === 'buffer') return NextResponse.json({ error: 'Nama koneksi Buffer mengikuti organisasi dan tidak dapat diubah manual' }, { status: 409 })
    await setEngineAccountName(db, providerId, body.accountName)
    // The label, not a credential — but still an event, because "whose account
    // does this tool access belong to" is exactly what an audit should answer.
    await logActivity(db, 'engine_account_named', { providerId, by: auth.member.username })
    return NextResponse.json({ ok: true, providerId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan nama akun'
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
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response

  const { providerId } = await params
  try {
    const db = await getDbOrThrow()
    if (providerId === 'buffer') {
      return NextResponse.json({ error: 'Arsipkan koneksi Buffer; key histori tidak dihapus' }, { status: 409 })
    } else await removeEngineKey(db, providerId)
    await logActivity(db, 'engine_api_key_cleared', { providerId, by: auth.member.username })
    return NextResponse.json({ ok: true, providerId })
  } catch (error) {
    if (error instanceof BufferConnectionConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    const message = error instanceof Error ? error.message : 'Gagal menghapus API key'
    const status = /tidak dikenal/i.test(message) ? 404 : 500
    return NextResponse.json({ error: message }, { status })
  }
}
