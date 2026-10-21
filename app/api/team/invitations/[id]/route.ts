import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { requireCompanyOwner } from '@/lib/auth/admin-access'
import { revokeInvitationRecord } from '@/lib/auth/invitation-store'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { sameOriginMutation } from '@/lib/auth/request-security'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const config = requireInvitationConfig()
    const db = await getDbOrThrow()
    await requireCompanyOwner(db, config, gate.member.id)
    const { id } = await params
    if (!id || id.length > 100) return selfServiceJson({ error: 'Undangan tidak valid' }, 400)
    const revoked = await revokeInvitationRecord(db, config, id)
    return revoked ? selfServiceJson({ ok: true }) : selfServiceJson({ error: 'Undangan sudah berubah' }, 409)
  } catch {
    return selfServiceJson({ error: 'Undangan belum dapat dicabut' }, 503)
  }
}
