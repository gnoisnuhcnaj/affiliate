import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { type SocialPlatform } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { createSocialAccount, listSocialAccounts, validateSocialAccount } from '@/lib/api-social-accounts'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const accounts = await listSocialAccounts(db)
    return NextResponse.json({ accounts })
  } catch (error) {
    console.error('GET social-accounts failed:', error)
    return NextResponse.json({ error: 'Failed to fetch social accounts' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as
      | { name?: string; platform?: string; handledBy?: string; notes?: string }
      | null
    const validationError = validateSocialAccount(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    const id = await createSocialAccount(db, {
      name: body!.name!,
      platform: body!.platform!.trim() as SocialPlatform,
      handledBy: body!.handledBy!.trim() as 'agent' | 'staff',
      notes: body?.notes,
    })
    if (!id) {
      return NextResponse.json(
        { error: `Akun "${body!.name!.trim()}" sudah terdaftar di platform ${body!.platform}` },
        { status: 409 },
      )
    }
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST social-accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create social account' }, { status: 500 })
  }
}
