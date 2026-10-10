import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { accounts } from '@/db/schema'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { linkAccountToIntegration, unlinkAccountIntegration } from '@/lib/api-auto-schedule'
import { matchesAkun } from '@/lib/account-connection'
import { normalizeUsername } from '@/lib/auto-schedule'
import { listEngineAccounts } from '@/lib/api-automate-tools'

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
  const body = (await request.json().catch(() => null)) as
    | { integrationId?: unknown; providerId?: unknown }
    | null
  if (!body || typeof body.integrationId !== 'string' || !body.integrationId.trim()) {
    return NextResponse.json({ error: 'Integration id wajib diisi' }, { status: 400 })
  }
  // Optional for now: a client that predates the registry sends only the id, and
  // refusing it would break the panel during a deploy. Absent means the default
  // engine, which is what every existing row already points at (ADR-0035).
  const providerId =
    typeof body.providerId === 'string' && body.providerId.trim() ? body.providerId.trim() : undefined

  try {
    const db = await getDbOrThrow()

    // Verify the identity BEFORE writing (ADR-0037). A mapping that points at
    // someone else's account is the silent failure this closes: it would store
    // happily and then post under an identity nobody chose.
    //
    // The status is still left 'unknown' afterwards — linking is not verifying,
    // and this check is about refusing an impossible mapping, not about
    // declaring the connection good.
    const verdict = await verifyLinkTarget(db, id, body.integrationId, providerId)
    if (verdict) return verdict

    await linkAccountToIntegration(db, id, body.integrationId, providerId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menghubungkan akun'
    const status = /tidak ditemukan/i.test(message) ? 404 : 400
    return NextResponse.json({ error: message }, { status })
  }
}

/**
 * Refuse a link whose engine account is not this Akun, or null when it is fine.
 *
 * Every failure gets its own wording because each sends the operator somewhere
 * different: a wrong account is fixed here, an unreachable engine is fixed by
 * waiting. Answering both with one message would send someone to re-pick an
 * account because the network was down.
 *
 * Never verifies anything into the database — the decision is returned, not stored.
 */
async function verifyLinkTarget(
  db: Awaited<ReturnType<typeof getDbOrThrow>>,
  accountId: string,
  integrationId: string,
  providerId: string | undefined,
): Promise<NextResponse | null> {
  const [akun] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1)
  if (!akun) return NextResponse.json({ error: 'Akun tidak ditemukan' }, { status: 404 })

  const resolved = providerId ?? 'postnify'
  const listed = await listEngineAccounts(db, resolved, akun.platform)
  switch (listed.kind) {
    case 'unknown_provider':
      return NextResponse.json({ error: 'Automate Tools tidak dikenal' }, { status: 404 })
    case 'platform_unsupported':
      return NextResponse.json(
        { error: `Platform ${akun.platform} belum bisa diposting lewat tool ini` },
        { status: 400 },
      )
    case 'unconfigured':
      // Blocking a link here would be right in principle — we cannot verify
      // without a key — but it would also mean a tool outage stops all linking.
      // Allowed through, and the sync will report it honestly as 'unknown'.
      return null
    case 'engine_error':
      return NextResponse.json(
        {
          error: `Tool tidak dapat dihubungi sehingga akun ini belum bisa diperiksa: ${listed.message}`,
        },
        { status: 502 },
      )
    case 'ok': {
      const integration = listed.accounts.find((a) => a.id === integrationId)
      if (!integration) {
        return NextResponse.json(
          { error: 'Akun tersebut tidak ada lagi di tool — daftar akunnya mungkin sudah berubah' },
          { status: 400 },
        )
      }
      if (!matchesAkun(integration, akun)) {
        // Name both sides. "Verifikasi gagal" tells the operator nothing about
        // which of the two things to correct.
        return NextResponse.json(
          {
            error: `Akun ini terdaftar di tool sebagai ${integration.platform}/${integration.profile ?? 'tanpa username'}, bukan ${akun.platform}/${normalizeUsername(akun.username) || 'tanpa username'}`,
          },
          { status: 400 },
        )
      }
      return null
    }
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
