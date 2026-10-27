import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { resetEnrolledPassword } from '@/lib/auth/reset'
import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '@/lib/auth/password-policy'
import { requireInvitationConfig } from '@/lib/auth/self-service'
import { selfServiceJson } from '@/lib/auth/self-service-http'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginMutation(request)) return selfServiceJson({ error: 'Origin ditolak' }, 403)
  const gate = await requirePagePermission('/team', 'manage')
  if (!gate.ok) return gate.response
  const body = await readAuthJson(request)
  const parsed = z.object({ password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH) }).strict().safeParse(body)
  if (!parsed.success) return selfServiceJson({ error: 'Password harus 6–256 karakter' }, 400)
  try {
    const config = requireInvitationConfig()
    const { id } = await params
    const provider = createAuthProvider(config)
    const result = await resetEnrolledPassword(await getDbOrThrow(), { issuer: config.issuer, organizationId: config.organizationId, applicationId: config.applicationId, actorStaffId: gate.member.id, realm: 'creator', principalId: id, password: parsed.data.password }, (subject, password) => provider.resetPassword(subject, password))
    return selfServiceJson(result, result.state === 'provisioned' ? 200 : 409)
  } catch {
    return selfServiceJson({ error: 'Password belum dapat disimpan atau akses ditolak' }, 409)
  }
}
