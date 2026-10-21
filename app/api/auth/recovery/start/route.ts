import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { startRecovery } from '@/lib/auth/recovery'
import { RECOVERY_COOKIE } from '@/lib/auth/invitation-store'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { requireSelfServiceConfig } from '@/lib/auth/self-service'
import { selfServiceJson, setSelfServiceCookie } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const schema = z.object({ username: z.string().trim().min(1).max(320), realm: z.enum(['staff', 'creator']) }).strict()
const message = 'Jika akun memenuhi syarat, instruksi pemulihan akan dikirim ke email terdaftar.'
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return selfServiceJson({ error: 'Data pemulihan tidak valid' }, 400)
  try {
    const config = requireSelfServiceConfig()
    const result = await startRecovery(await getDbOrThrow(), config, parsed.data.realm, parsed.data.username, createAuthProvider(config))
    const response = selfServiceJson({ state: 'sent', message })
    setSelfServiceCookie(response, RECOVERY_COOKIE, result.token, result.expiresAt)
    return response
  } catch {
    // Neither provider delivery failures nor account existence are revealed here.
    return selfServiceJson({ state: 'sent', message })
  }
}
