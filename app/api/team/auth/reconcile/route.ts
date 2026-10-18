import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { reconcileProvisioning } from '@/lib/auth/reconciliation'

const schema = z.object({ operationId: z.string().min(1).max(100), subject: z.uuid() })
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Bukti operasi tidak valid' }, { status: 400 })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Konfigurasi Auth belum siap' }, { status: 503 })
    const result = await reconcileProvisioning(await getDbOrThrow(), { ...config, ...parsed.data, actorStaffId: gate.member.id }, createAuthProvider(config).inspectProvisionedUser)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Bukti operasi remote tidak cocok atau akses ditolak' }, { status: 409 }) }
}
