import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import type { AffiliatePlatform } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { createAffiliateAccount, listAffiliateAccounts, validateAffiliateAccount } from '@/lib/api-affiliate-accounts'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const accounts = await listAffiliateAccounts(db)
    return NextResponse.json({ accounts })
  } catch (error) {
    console.error('GET affiliate-accounts failed:', error)
    return NextResponse.json({ error: 'Failed to fetch affiliate accounts' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { name?: string; platform?: string; notes?: string } | null
    const validationError = validateAffiliateAccount(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    const id = await createAffiliateAccount(db, {
      name: body!.name!,
      platform: body!.platform!.trim() as AffiliatePlatform,
      notes: body?.notes,
    })
    if (!id) {
      return NextResponse.json({ error: `Akun affiliate "${body!.name!.trim()}" (${body!.platform}) sudah terdaftar` }, { status: 409 })
    }
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST affiliate-accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create affiliate account' }, { status: 500 })
  }
}
