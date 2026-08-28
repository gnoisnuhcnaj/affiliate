import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { createAccount, credentialsUnavailableResponse, listAccounts, validateAccount, type AccountInput } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/** GET /api/accounts — the full account registry; passwords never included. */
export async function GET() {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    return NextResponse.json({ accounts: await listAccounts(db) })
  } catch (error) {
    console.error('GET accounts failed:', error)
    return NextResponse.json({ error: 'Failed to fetch accounts' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as AccountInput | null
    const validationError = validateAccount(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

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
      return NextResponse.json({ error: 'PIC tidak ditemukan di anggota tim' }, { status: 400 })
    }
    return NextResponse.json({ id: result }, { status: 201 })
  } catch (error) {
    console.error('POST accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}
