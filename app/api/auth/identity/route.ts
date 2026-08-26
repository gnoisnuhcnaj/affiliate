import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { SESSION_TTL_MS } from '@/lib/dashboard-auth'
import { MEMBER_COOKIE, resolveActiveMember } from '@/lib/identity'

export const dynamic = 'force-dynamic'

/** Current lightweight identity, or null when none is picked yet. */
export async function GET() {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const db = await getDbOrThrow()
    const memberId = (await cookies()).get(MEMBER_COOKIE)?.value
    const member = await resolveActiveMember(db, memberId)
    return NextResponse.json({ member })
  } catch (error) {
    console.error('GET identity failed:', error)
    return NextResponse.json({ error: 'Failed to fetch identity' }, { status: 500 })
  }
}

/** Pick/switch identity: validates the member exists and is active, then stores it. */
export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { memberId?: string } | null
    if (!body?.memberId) return NextResponse.json({ error: 'Pilih identitas dulu' }, { status: 400 })

    const db = await getDbOrThrow()
    const member = await resolveActiveMember(db, body.memberId)
    if (!member) return NextResponse.json({ error: 'Anggota tim tidak ditemukan atau tidak aktif' }, { status: 400 })

    const res = NextResponse.json({ ok: true, member })
    res.cookies.set(MEMBER_COOKIE, member.id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_TTL_MS / 1000,
      path: '/',
    })
    return res
  } catch (error) {
    console.error('POST identity failed:', error)
    return NextResponse.json({ error: 'Failed to set identity' }, { status: 500 })
  }
}
