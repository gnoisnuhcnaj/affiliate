import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { claimInvitation } from '@/lib/auth/invitations'
import { INVITATION_CLAIM_COOKIE, readInvitationClaim } from '@/lib/auth/invitation-store'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

const schema = z.object({ firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100),
  email: z.email().max(320), password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH) }).strict()
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success || parsed.data.firstName.length + 1 + parsed.data.lastName.length > 100) return selfServiceJson({ error: 'Nama depan, nama belakang, email dan password 6–256 karakter diperlukan' }, 400)
  try {
    const config = requireInvitationConfig()
    const token = (await cookies()).get(INVITATION_CLAIM_COOKIE)?.value
    const db = await getDbOrThrow()
    const claim = await readInvitationClaim(db, token, config)
    if (!token || !claim || claim.invitation.issuer !== config.issuer || claim.invitation.organizationId !== config.organizationId || claim.invitation.applicationId !== config.applicationId) {
      return selfServiceJson({ error: 'Undangan tidak berlaku' }, 400)
    }
    const provider = createAuthProvider(config)
    const result = await claimInvitation(db, config, { ...parsed.data, invitationId: claim.invitation.id, claimToken: token }, provider)
    return selfServiceJson({ ...result, realm: claim.invitation.realm }, result.state === 'uncertain' ? 202 : 200)
  } catch {
    return selfServiceJson({ error: 'Pendaftaran ditolak atau sudah dimulai. Periksa status sebelum mencoba lagi.' }, 409)
  }
}
