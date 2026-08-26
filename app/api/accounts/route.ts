import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { createAccount, listAccounts, validateAccount, type AccountInput } from '@/lib/api-accounts'
import { credentialsSecretConfigured } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/** GET /api/accounts — the full account registry; passwords never included. */
export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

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
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as AccountInput | null
    const validationError = validateAccount(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    // Storing a credential is pointless without the key that reads it back.
    if (body!.password && !credentialsSecretConfigured()) {
      return NextResponse.json(
        { error: 'CREDENTIALS_SECRET belum dikonfigurasi di server' },
        { status: 503 },
      )
    }

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const result = await createAccount(db, body!)
    if (result === 'duplicate') {
      return NextResponse.json(
        { error: `Akun "${body!.username!.trim()}" sudah terdaftar di platform ${body!.platform!.trim()}` },
        { status: 409 },
      )
    }
    return NextResponse.json({ id: result }, { status: 201 })
  } catch (error) {
    console.error('POST accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}
