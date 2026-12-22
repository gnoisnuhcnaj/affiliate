import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { hasPagePermission } from '@/lib/pages'
import { createAccount, carriesCommissionPii, credentialsUnavailableResponse, listAccounts, validateAccount, type AccountInput } from '@/lib/api-accounts'
import { rebuildQueue } from '@/lib/api-auto-schedule'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/** GET /api/accounts — the full account registry; passwords never included. */
export async function GET() {
  try {
    const auth = await requirePagePermission('/accounts', 'view')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    // The KTP identity is PII and ADMIN-ONLY (2026-10-01): an editor still gets
    // the whole registry they need for the queue and the pickers, but the ID
    // fields come back null for them rather than being hidden client-side —
    // hiding in the UI would leave them in the payload, which is the thing that
    // actually leaks.
    return NextResponse.json({ accounts: await listAccounts(db, hasPagePermission(auth.member, '/accounts', 'manage')) })
  } catch (error) {
    console.error('GET accounts failed:', error)
    return NextResponse.json({ error: 'Failed to fetch accounts' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requirePagePermission('/accounts', 'edit')
    if (!auth.ok) return auth.response
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }

    const body = (await request.json().catch(() => null)) as AccountInput | null
    const validationError = validateAccount(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    // Admin-only fields, refused outright for anyone else (2026-10-01). Not a
    // silent strip: a client that SENT them and got a 201 would believe they
    // were stored. 403 says the write was understood and denied.
    if (!hasPagePermission(auth.member, '/accounts', 'manage') && carriesCommissionPii(body)) {
      return NextResponse.json(
        { error: 'Hanya admin yang dapat mengisi data verifikasi komisi dan KTP' },
        { status: 403 },
      )
    }

    // Storing a credential is pointless without the key that reads it back.
    if (body!.password && !credentialsSecretConfigured()) return credentialsUnavailableResponse()

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const result = await createAccount(db, body!)
    if (result === 'duplicate') {
      return NextResponse.json(
        { error: `Akun "${body!.username!.trim()}" sudah terdaftar di platform ${body!.platform!.trim()}` },
        { status: 409 },
      )
    }
    if (result === 'bad_pic') {
      return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
    }

    // Registering an Akun changes which platform rows the queue CAN build, so
    // it rebuilds here the same way creating an Unggahan does (ADR-0023):
    // without this the Content keeps showing "No Account" for a platform that
    // now has a matching Akun, and nothing else would ever rebuild it.
    //
    // Failure is logged, not returned — the Akun already exists, and a 500 here
    // would tell the caller it failed when it did not (a retry then 409s). The
    // queue is derived data: it can be rebuilt later.
    try {
      await rebuildQueue(db)
    } catch (error) {
      console.error('queue rebuild after account create failed:', error)
    }

    return NextResponse.json({ id: result }, { status: 201 })
  } catch (error) {
    console.error('POST accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}
