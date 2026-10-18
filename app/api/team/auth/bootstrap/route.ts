import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRole } from '@/lib/api-auth-middleware'
import { getDbOrThrow } from '@/db'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { bootstrapCompanyOwner } from '@/lib/auth/bootstrap-owner'

const bodySchema = z.object({ email: z.email(), password: z.string().min(12).max(256), emailOwnershipConfirmed: z.literal(true) })
export async function POST(request: Request) {
  const expected = process.env.AUTH_OWNER_BOOTSTRAP_TOKEN?.trim()
  if (!expected) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const provided = request.headers.get('x-auth-bootstrap-token') ?? ''
  const a = Buffer.from(provided), b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = bodySchema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Email nyata, konfirmasi kepemilikan dan password minimal 12 karakter diperlukan' }, { status: 400 })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Supabase Auth belum diaktifkan' }, { status: 503 })
    const result = await bootstrapCompanyOwner(await getDbOrThrow(), config, { staffId: gate.member.id, ...parsed.data }, createAuthProvider(config).provision)
    return NextResponse.json(result, { status: result.state === 'uncertain' ? 202 : 200, headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Bootstrap ditolak atau sudah direservasi; jangan mencoba mengadopsi akun otomatis' }, { status: 409 }) }
}
