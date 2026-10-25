import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { createCreatorProfile, listCreatorProfiles } from '@/lib/api-creator-profiles'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const noStore = { 'Cache-Control': 'no-store' }
const createSchema = z.object({ name: z.string(), username: z.string(), password: z.string() }).strict()
export async function GET() {
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const db = await getDbOrThrow()
    const freelancers = await listCreatorProfiles(db)
    const accountManagement = await getAccountManagement(db, gate.member.id)
    const auth = await listPrincipalAuthViews(db, 'creator', freelancers.map(freelancer => freelancer.id), gate.member.id, accountManagement)
    return NextResponse.json({ freelancers: freelancers.map(freelancer => ({ ...freelancer, auth: auth.get(freelancer.id) ?? { state: 'none' }, email: auth.get(freelancer.id)?.email, emailVerified: auth.get(freelancer.id)?.emailVerified })), accountManagement }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Data akun Creator tidak dapat dimuat' }, { status: 503, headers: noStore })
  }
}

/** Direct credentials remain legacy-only; Supabase recipients claim invitations themselves. */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'supabase') return NextResponse.json({ error: 'Pembuatan login langsung dihentikan. Gunakan undangan Creator.' }, { status: 410, headers: noStore })
    const parsed = createSchema.safeParse(await readAuthJson(request))
    if (!parsed.success) return NextResponse.json({ error: 'Nama, Username dan password diperlukan' }, { status: 400, headers: noStore })
    const result = await createCreatorProfile(await getDbOrThrow(), parsed.data)
    return NextResponse.json(result, { status: 201, headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Data tidak valid atau Username sudah dipakai' }, { status: 409, headers: noStore })
  }
}
