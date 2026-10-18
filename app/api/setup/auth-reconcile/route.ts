import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { reconcileProvisioning } from '@/lib/auth/reconciliation'

const schema = z.object({ operationId: z.string().min(1).max(100), subject: z.uuid(), staffId: z.string().min(1).max(100) })
/** Operator-only recovery after first-owner enrollment revoked the legacy cookie.
 * No normal login is issued here; remote operation proof and reserved actor must
 * match. Remove the dedicated operator secret after bootstrap is confirmed.
 */
export async function POST(request: Request) {
  const expected = process.env.AUTH_OWNER_BOOTSTRAP_TOKEN?.trim()
  if (!expected) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const a = Buffer.from(request.headers.get('x-auth-bootstrap-token') ?? ''), b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Bukti operasi tidak valid' }, { status: 400 })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Konfigurasi Auth belum siap' }, { status: 503 })
    const result = await reconcileProvisioning(await getDbOrThrow(), { ...config, operationId: parsed.data.operationId,
      subject: parsed.data.subject, actorStaffId: parsed.data.staffId, bootstrap: true }, createAuthProvider(config).inspectProvisionedUser)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Bukti remote tidak cocok atau bootstrap tidak dapat dipulihkan lewat jalur ini' }, { status: 409 }) }
}
