import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { updateCreatorProfile } from '@/lib/api-creator-profiles'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { z } from 'zod'

const noStore = { 'Cache-Control': 'no-store' }
const patchSchema = z.object({ name: z.string().optional(), firstName: z.string().optional(), lastName: z.string().optional(), username: z.string().optional(),
  password: z.string().optional(), archived: z.boolean().optional(), expectedRevision: z.number().int().positive() }).strict()
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = patchSchema.safeParse(await readAuthJson(request))
  if (!parsed.success) return NextResponse.json({ error: 'Data profil tidak valid' }, { status: 400, headers: noStore })
  const body = parsed.data
  const gate = await requirePagePermission('/team', body.archived === undefined ? 'edit' : 'manage'); if (!gate.ok) return gate.response
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: noStore })
  try {
    const config = readAuthRuntimeConfig(process.env)
    if (config.provider === 'supabase' && (body.password !== undefined || body.username !== undefined)) return NextResponse.json({ error: 'Gunakan aksi kelola login; edit profil tidak menerima kredensial lokal' }, { status: 400, headers: noStore })
    await updateCreatorProfile(await getDbOrThrow(), (await params).id, { expectedRevision: body.expectedRevision,
      name: body.name, firstName: body.firstName, lastName: body.lastName, username: body.username,
      password: body.password, archived: body.archived })
    return NextResponse.json({ ok: true }, { headers: noStore })
  } catch { return NextResponse.json({ error: 'Profil tidak valid, ID sudah dipakai, atau versi berubah' }, { status: 409, headers: noStore }) }
}
