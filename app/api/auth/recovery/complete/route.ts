import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { completeRecovery } from '@/lib/auth/recovery'
import { RECOVERY_COOKIE } from '@/lib/auth/invitation-store'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { requireSelfServiceConfig } from '@/lib/auth/self-service'
import { selfServiceJson, setSelfServiceCookie } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const schema = z.object({ password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH) }).strict()
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return selfServiceJson({ error: 'Password harus 6–256 karakter' }, 400)
  try {
    const config = requireSelfServiceConfig()
    const token = (await cookies()).get(RECOVERY_COOKIE)?.value
    const result = await completeRecovery(await getDbOrThrow(), config, token, parsed.data.password, createAuthProvider(config))
    const response = selfServiceJson(result)
    setSelfServiceCookie(response, RECOVERY_COOKIE, '', new Date(0).toISOString())
    return response
  } catch {
    return selfServiceJson({ error: 'Password belum dapat diperbarui. Mulai pemulihan baru sebelum mencoba lagi.' }, 409)
  }
}
