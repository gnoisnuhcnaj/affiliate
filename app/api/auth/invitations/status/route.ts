import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { invitationStatus } from '@/lib/auth/invitations'
import { INVITATION_CLAIM_COOKIE, readInvitationClaim } from '@/lib/auth/invitation-store'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'

export const dynamic = 'force-dynamic'
export async function GET() {
  try {
    const config = requireInvitationConfig()
    const token = (await cookies()).get(INVITATION_CLAIM_COOKIE)?.value
    const db = await getDbOrThrow()
    const claim = await readInvitationClaim(db, token, config)
    if (!claim || claim.invitation.issuer !== config.issuer || claim.invitation.organizationId !== config.organizationId || claim.invitation.applicationId !== config.applicationId) {
      return selfServiceJson({ error: 'Undangan tidak berlaku' }, 400)
    }
    const result = await invitationStatus(db, config, token)
    if (!result) return selfServiceJson({ error: 'Undangan tidak berlaku' }, 400)
    const state = result.state === 'open' ? 'ready' : result.state === 'claimed' ? 'uncertain' : result.state
    return selfServiceJson({ state, realm: result.realm, username: result.username, expiresAt: result.expiresAt })
  } catch {
    return selfServiceJson({ error: 'Undangan belum tersedia' }, 503)
  }
}
