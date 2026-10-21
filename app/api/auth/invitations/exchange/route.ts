import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { exchangeInvitationToken, INVITATION_CLAIM_COOKIE, isCapability } from '@/lib/auth/invitation-store'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson, setSelfServiceCookie } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const schema = z.object({ token: z.string().max(100) }).strict()
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success || !isCapability(parsed.data.token, 'in1')) return selfServiceJson({ error: 'Undangan tidak berlaku' }, 400)
  try {
    const config = requireInvitationConfig()
    const result = await exchangeInvitationToken(await getDbOrThrow(), parsed.data.token, config)
    if (!result) return selfServiceJson({ error: 'Undangan tidak berlaku' }, 400)
    const response = selfServiceJson({ state: 'ready', realm: result.invitation.realm, expiresAt: result.expiresAt })
    setSelfServiceCookie(response, INVITATION_CLAIM_COOKIE, result.token, result.expiresAt)
    return response
  } catch {
    return selfServiceJson({ error: 'Undangan belum tersedia' }, 503)
  }
}
