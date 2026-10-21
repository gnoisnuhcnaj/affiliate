import { cookies } from 'next/headers'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { verifyRecoveryCode } from '@/lib/auth/recovery'
import { RECOVERY_COOKIE } from '@/lib/auth/invitation-store'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { requireSelfServiceConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const schema = z.object({ code: z.string().regex(/^[0-9]{6,8}$/) }).strict()
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return selfServiceJson({ error: 'Kode tidak valid' }, 400)
  try {
    const config = requireSelfServiceConfig()
    const token = (await cookies()).get(RECOVERY_COOKIE)?.value
    return selfServiceJson(await verifyRecoveryCode(await getDbOrThrow(), config, token, parsed.data.code, createAuthProvider(config)))
  } catch {
    return selfServiceJson({ error: 'Kode atau status pemulihan tidak dapat diverifikasi' }, 409)
  }
}
