import { requireRole } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { selfServiceJson } from '@/lib/auth/self-service-http'

/** Retired: normal human logins are provisioned only by recipient-claimed invitations. */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  return selfServiceJson({ error: 'Pemberian login langsung dihentikan. Gunakan undangan.' }, 410)
}
