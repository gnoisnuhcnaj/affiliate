import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { iamIdentities, iamOrganizations, iamPrincipalMappings } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { provisionPrincipal } from '@/lib/auth/provisioning'
import { resetEnrolledPassword } from '@/lib/auth/reset'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { requireCompanyOwner } from '@/lib/auth/admin-access'

const mutationSchema = z.object({ action: z.enum(['provision', 'reset']), realm: z.enum(['staff', 'creator']), principalId: z.string().min(1).max(100),
  email: z.email().optional(), password: z.string().min(12).max(256), emailOwnershipConfirmed: z.boolean().optional() })

export async function GET() {
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'legacy') return NextResponse.json({ enabled: false, canManage: false, bootstrapAvailable: false, currentStaffId: gate.member.id, identities: [] }, { headers: { 'Cache-Control': 'no-store' } })
    const db = await getDbOrThrow()
    const owner = await requireCompanyOwner(db, config, gate.member.id).then(() => true).catch(() => false)
    const [organization] = await db.select({ id: iamOrganizations.id }).from(iamOrganizations).where(eq(iamOrganizations.id, config.organizationId)).limit(1)
    const bootstrapAvailable = !organization && Boolean(process.env.AUTH_OWNER_BOOTSTRAP_TOKEN?.trim())
    const identities = await db.select({ realm: iamPrincipalMappings.realm, staffId: iamPrincipalMappings.staffId,
      creatorProfileId: iamPrincipalMappings.creatorProfileId, state: iamIdentities.state, active: iamIdentities.active })
      .from(iamPrincipalMappings).innerJoin(iamIdentities, eq(iamIdentities.id, iamPrincipalMappings.identityId))
      .where(and(eq(iamPrincipalMappings.organizationId, config.organizationId), eq(iamPrincipalMappings.applicationId, config.applicationId), eq(iamIdentities.issuer, config.issuer)))
    return NextResponse.json({ enabled: true, canManage: owner, bootstrapAvailable, currentStaffId: gate.member.id, identities }, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Konfigurasi Auth belum siap' }, { status: 503 }) }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = mutationSchema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Data Auth tidak valid; password minimal 12 karakter' }, { status: 400 })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Supabase Auth belum diaktifkan' }, { status: 503 })
    const db = await getDbOrThrow()
    const provider = createAuthProvider(config)
    const input = { ...config, ...parsed.data, actorStaffId: gate.member.id }
    const result = input.action === 'reset'
      ? await resetEnrolledPassword(db, input, provider.resetPassword)
      : await provisionPrincipal(db, { ...input, email: input.email ?? '', emailOwnershipConfirmed: input.emailOwnershipConfirmed === true }, provider.provision)
    return NextResponse.json(result, { status: result.state === 'uncertain' ? 202 : 200, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Operasi ditolak atau belum dapat diselesaikan. Periksa status sebelum mencoba lagi.' }, { status: 409 })
  }
}
