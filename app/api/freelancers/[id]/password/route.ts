import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { requestAdminRecovery } from '@/lib/auth/recovery'
import { requireSelfServiceConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const body = await readAuthJson(request)
  if (!z.object({}).strict().safeParse(body).success) return selfServiceJson({ error: 'Admin tidak menetapkan password pengguna; gunakan pemulihan email' }, 400)
  try {
    const config = requireSelfServiceConfig()
    const { id } = await params
    return selfServiceJson(await requestAdminRecovery(await getDbOrThrow(), config, 'creator', id, createAuthProvider(config), gate.member.id))
  } catch {
    return selfServiceJson({ error: 'Pemulihan email belum tersedia atau akses ditolak' }, 409)
  }
}
