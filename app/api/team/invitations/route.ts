import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requireRole } from '@/lib/api-auth-middleware'
import { requireCompanyOwner } from '@/lib/auth/admin-access'
import { createInvitation } from '@/lib/auth/invitations'
import { listInvitationRecords } from '@/lib/auth/invitation-store'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

export const dynamic = 'force-dynamic'
const schema = z.object({ realm: z.enum(['staff', 'creator']) }).strict()

export async function GET() {
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const config = requireInvitationConfig()
    const db = await getDbOrThrow()
    await requireCompanyOwner(db, config, gate.member.id)
    return selfServiceJson({ invitations: await listInvitationRecords(db, config) })
  } catch {
    return selfServiceJson({ error: 'Undangan belum tersedia atau akses ditolak' }, 503)
  }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return selfServiceJson({ error: 'Jenis undangan tidak valid' }, 400)
  try {
    const config = requireInvitationConfig()
    const result = await createInvitation(await getDbOrThrow(), config, { realm: parsed.data.realm, inviterStaffId: gate.member.id })
    const url = new URL('/join', config.appOrigin)
    url.hash = new URLSearchParams({ token: result.token }).toString()
    return selfServiceJson({ id: result.invitation.id, url: url.toString(), expiresAt: result.invitation.expiresAt }, 201)
  } catch {
    return selfServiceJson({ error: 'Undangan belum tersedia atau akses ditolak' }, 503)
  }
}
