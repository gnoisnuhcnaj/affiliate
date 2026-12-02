import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { resolveVerifiedStaffPrincipal } from '@/lib/workspaces/session'
import {
  InternalInventorySetupConflictError, InternalInventorySetupForbiddenError, InternalInventorySetupInputError,
  InternalInventorySetupUnavailableError, activateInternalInventoryWorkspace, getInternalInventorySetupBinding,
  readInternalInventorySetupStatus, requireInternalInventoryFounder, type InternalInventorySetupPrincipal,
} from '@/lib/agent-auth/internal-inventory-activation'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'Referrer-Policy': 'no-referrer' }
const unavailable = () => Response.json({ status: 'not_ready' }, { status: 503, headers })
const unauthorized = () => Response.json({ error: 'Unauthorized' }, { status: 401, headers })
const forbidden = () => Response.json({ error: 'Akses pengelola perusahaan diperlukan' }, { status: 403, headers })

/** Exact configured scope plus the freshly verified session mapping, never request fields. */
async function founderPrincipal(db: Awaited<ReturnType<typeof getDbOrThrow>>) {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value
  const verified = await resolveVerifiedStaffPrincipal(db, cookie)
  if (!verified) return null
  const principal: InternalInventorySetupPrincipal = {
    staffId: verified.principal.staffId, identityId: verified.principal.identityId,
    mappingId: verified.mappingId, issuer: verified.principal.issuer, subject: verified.principal.subject,
    organizationId: verified.organizationId, applicationId: verified.applicationId,
  }
  return principal
}

export async function GET() {
  const db = await getDbOrThrow().catch(() => null)
  if (!db) return unavailable()
  const principal = await founderPrincipal(db).catch(() => null)
  if (!principal) return unauthorized()
  try {
    await requireInternalInventoryFounder(db, principal)
  } catch (error) {
    if (error instanceof InternalInventorySetupForbiddenError) return forbidden()
    return Response.json({ status: 'not_ready' }, { headers })
  }
  const binding = await getInternalInventorySetupBinding()
  if (!binding || binding.organizationId !== principal.organizationId || binding.applicationId !== principal.applicationId) {
    return Response.json({ status: 'not_ready' }, { headers })
  }
  try {
    return Response.json({ status: await readInternalInventorySetupStatus(db, principal, binding) }, { headers })
  } catch { return unavailable() }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return Response.json({ error: 'Origin ditolak' }, { status: 403, headers })
  const db = await getDbOrThrow().catch(() => null)
  if (!db) return unavailable()
  const principal = await founderPrincipal(db).catch(() => null)
  if (!principal) return unauthorized()
  try {
    await requireInternalInventoryFounder(db, principal)
  } catch (error) {
    if (error instanceof InternalInventorySetupForbiddenError) return forbidden()
    return unavailable()
  }
  const binding = await getInternalInventorySetupBinding()
  if (!binding || binding.organizationId !== principal.organizationId || binding.applicationId !== principal.applicationId) return unavailable()
  const body: unknown = await readAuthJson(request, 2048)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'name') ||
    typeof (body as { name?: unknown }).name !== 'string') {
    return Response.json({ error: 'Body tidak valid' }, { status: 400, headers })
  }
  try {
    const result = await activateInternalInventoryWorkspace(db, principal, (body as { name: string }).name)
    return Response.json({ status: 'active', created: result.created }, { headers })
  } catch (error) {
    if (error instanceof InternalInventorySetupInputError) return Response.json({ error: error.message }, { status: 400, headers })
    if (error instanceof InternalInventorySetupForbiddenError) return forbidden()
    if (error instanceof InternalInventorySetupConflictError) return Response.json({ error: error.message }, { status: 409, headers })
    if (error instanceof InternalInventorySetupUnavailableError) return unavailable()
    return unavailable()
  }
}

export const dynamic = 'force-dynamic'
