import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { resetEnrolledPassword } from '@/lib/auth/reset'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'
import { z } from 'zod'

const schema = z.object({ password: z.string().min(12).max(256) })
const noStore = { 'Cache-Control': 'no-store' }

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Password minimal 12 karakter' }, { status: 400, headers: noStore })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Supabase Auth belum diaktifkan' }, { status: 503, headers: noStore })
    if (!sessionSecret() || !credentialsSecretConfigured()) return NextResponse.json({ error: 'Konfigurasi sesi atau enkripsi Auth belum siap' }, { status: 503, headers: noStore })
    const db = await getDbOrThrow()
    const result = await resetEnrolledPassword(db, { ...config, realm: 'creator', principalId: (await params).id,
      actorStaffId: gate.member.id, password: parsed.data.password }, createAuthProvider(config).resetPassword)
    return NextResponse.json(result, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Reset ditolak atau belum dapat diselesaikan. Periksa status Auth.' }, { status: 409, headers: noStore })
  }
}
