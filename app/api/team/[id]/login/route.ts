import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { teamMembers } from '@/db/schema'
import { requireRole } from '@/lib/api-auth-middleware'
import { isValidUsername, normalizeUsername } from '@/lib/staff-auth'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { createAuthProvider } from '@/lib/auth/supabase-client'
import { provisionNewPrincipal, type ProvisionPrincipalInput } from '@/lib/auth/provisioning'
import { requireCompanyOwner } from '@/lib/auth/admin-access'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'
import { z } from 'zod'

const schema = z.object({ username: z.string().min(3).max(20), email: z.email(),
  password: z.string().min(12).max(256), emailOwnershipConfirmed: z.literal(true) })
const noStore = { 'Cache-Control': 'no-store' }

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
  const gate = await requireRole('admin')
  if (!gate.ok) return gate.response
  const parsed = schema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Email, kepemilikan email, username, dan password 12–256 karakter diperlukan' }, { status: 400, headers: noStore })
  const username = normalizeUsername(parsed.data.username)
  if (!isValidUsername(username)) return NextResponse.json({ error: 'Username tidak valid' }, { status: 400, headers: noStore })
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return NextResponse.json({ error: 'Pengaktifan login tersedia melalui Supabase Auth' }, { status: 503, headers: noStore })
    if (!sessionSecret() || !credentialsSecretConfigured()) return NextResponse.json({ error: 'Konfigurasi sesi atau enkripsi Auth belum siap' }, { status: 503, headers: noStore })
    const db = await getDbOrThrow()
    await requireCompanyOwner(db, config, gate.member.id)
    const { id } = await params
    const input: ProvisionPrincipalInput = { ...config, realm: 'staff', principalId: id, actorStaffId: gate.member.id,
      username, email: parsed.data.email, password: parsed.data.password, emailOwnershipConfirmed: true }
    const result = await provisionNewPrincipal(db, input, createAuthProvider(config).provision, async tx => {
      const [updated] = await tx.update(teamMembers).set({ username, passwordHash: null })
        .where(and(eq(teamMembers.id, id), eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active'), isNull(teamMembers.username), isNull(teamMembers.passwordHash)))
        .returning()
      if (!updated?.username) throw new Error('Principal tidak eligible untuk login')
      return updated.username
    })
    return NextResponse.json({ id, state: result.state, identityId: result.identityId, operationId: result.operationId },
      { status: result.state === 'uncertain' ? 202 : 200, headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Pengaktifan login ditolak atau sudah direservasi. Periksa status sebelum mencoba lagi.' }, { status: 409, headers: noStore })
  }
}
