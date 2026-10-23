import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { createFirstSupabaseOwner, OwnerSetupClosedError } from '@/lib/auth/bootstrap-owner'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'

const schema = z.object({ name: z.string().trim().min(1).max(100), username: z.string().trim().min(3).max(20),
  email: z.email(), password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH), emailOwnershipConfirmed: z.literal(true) }).strict()
const reply = (data: Record<string, unknown>, status: number) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

/** Operator-token initial setup only; deliberately no cookie/session requirement. */
export async function POST(request: Request) {
  const expected = process.env.AUTH_OWNER_BOOTSTRAP_TOKEN?.trim()
  if (!expected) return reply({ error: 'Not found' }, 404)
  if (!sameOriginMutation(request)) return reply({ error: 'Origin ditolak' }, 403)
  const provided = Buffer.from(request.headers.get('x-auth-bootstrap-token') ?? '')
  const wanted = Buffer.from(expected)
  if (provided.length !== wanted.length || !timingSafeEqual(provided, wanted)) return reply({ error: 'Token setup tidak valid' }, 401)
  if (!sessionSecret() || !credentialsSecretConfigured()) return reply({ error: 'Konfigurasi keamanan belum lengkap' }, 503)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return reply({ error: 'Data setup tidak valid. Periksa nama, username, email nyata, password dan konfirmasi kepemilikan.' }, 400)
  let config: ReturnType<typeof readAuthRuntimeConfig>
  try { config = readAuthRuntimeConfig(process.env, { admin: true }) }
  catch { return reply({ error: 'Konfigurasi Supabase Auth belum lengkap' }, 503) }
  if (config.provider !== 'supabase') return reply({ error: 'Setup ini memerlukan Supabase Auth' }, 503)
  try {
    const result = await createFirstSupabaseOwner(await getDbOrThrow(), config, parsed.data, createAuthProvider(config).provision)
    return reply({ ...result, ...(result.state === 'provisioned' ? { next: '/login' } : {}) }, result.state === 'provisioned' ? 201 : 202)
  } catch (error) {
    if (error instanceof OwnerSetupClosedError) return reply({ error: error.message }, 409)
    return reply({ error: 'Setup belum dapat diselesaikan. Jangan ulangi pendaftaran sebelum status reservasi diperiksa.' }, 503)
  }
}
