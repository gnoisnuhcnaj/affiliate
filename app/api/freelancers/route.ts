import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { createFreelancer, listFreelancers } from '@/lib/api-freelancers'
import { getAccountManagement, listPrincipalAuthViews } from '@/lib/auth/account-management'
import { readAuthRuntimeConfig, type SupabaseRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { sessionSecret } from '@/lib/session-config'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { nanoid } from 'nanoid'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { z } from 'zod'

const noStore = { 'Cache-Control': 'no-store' }
const createSchema = z.object({ name: z.string(), dateJoin: z.string(), username: z.string(),
  password: z.string().optional(), email: z.string().optional(), emailOwnershipConfirmed: z.boolean().optional() }).strict()

export async function GET() {
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const db = await getDbOrThrow()
    const freelancers = await listFreelancers(db)
    const accountManagement = await getAccountManagement(db, gate.member.id)
    const auth = await listPrincipalAuthViews(db, 'creator', freelancers.map(freelancer => freelancer.id), gate.member.id, accountManagement)
    return NextResponse.json({ freelancers: freelancers.map(freelancer => ({ ...freelancer, auth: auth.get(freelancer.id) ?? { state: 'none' } })), accountManagement }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Data freelancer tidak dapat dimuat' }, { status: 503, headers: noStore })
  }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = createSchema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Isi nama, tanggal bergabung dan ID login' }, { status: 400, headers: noStore })
  const body = parsed.data
  try {
    const config = readAuthRuntimeConfig(process.env)
    const db = await getDbOrThrow()
    if (config.provider === 'supabase') {
      let adminConfig: SupabaseRuntimeConfig
      try {
        const adminRuntime = readAuthRuntimeConfig(process.env, { admin: true })
        if (adminRuntime.provider !== 'supabase') return NextResponse.json({ error: 'Supabase Auth belum diaktifkan' }, { status: 503, headers: noStore })
        adminConfig = adminRuntime
      }
      catch { return NextResponse.json({ error: 'Konfigurasi Supabase Auth belum siap' }, { status: 503, headers: noStore }) }
      if (!sessionSecret() || !credentialsSecretConfigured()) return NextResponse.json({ error: 'Konfigurasi sesi atau enkripsi Auth belum siap' }, { status: 503, headers: noStore })
      if (typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 256 || typeof body.email !== 'string' || body.email.length > 320 || body.emailOwnershipConfirmed !== true) {
        return NextResponse.json({ error: 'Email, konfirmasi kepemilikan, dan password 12–256 karakter diperlukan' }, { status: 400, headers: noStore })
      }
      const id = nanoid()
      const result = await createFreelancer(db, { id, name: body.name, dateJoin: body.dateJoin, username: body.username,
        password: body.password, email: body.email, emailOwnershipConfirmed: true }, {
        provider: 'supabase', provision: { scope: { ...adminConfig, actorStaffId: gate.member.id }, remote: createAuthProvider(adminConfig).provision },
      })
      return NextResponse.json(result, { status: 'state' in result && result.state === 'uncertain' ? 202 : 201, headers: noStore })
    }
    if (typeof body.password !== 'string') return NextResponse.json({ error: 'Password wajib diisi' }, { status: 400 })
    return NextResponse.json(await createFreelancer(db, { name: body.name, dateJoin: body.dateJoin, username: body.username, password: body.password }), { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Data tidak valid, email/username sudah dipakai, atau provisioning ditolak' }, { status: 409, headers: noStore })
  }
}
