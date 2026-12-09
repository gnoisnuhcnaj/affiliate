import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import {
  agentAiProfileMutationSchema,
  createAgentAiProfile,
  listActiveAgentAiProfiles,
  revokeAgentAiProfile,
  updateAgentAiProfile,
} from '@/lib/agent-ai-profiles'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

function forbiddenFounderOnly() {
  return NextResponse.json(
    { error: 'Pengaturan Agent AI hanya tersedia khusus Founder.' },
    { status: 403, headers: HEADERS },
  )
}

export async function GET() {
  const gate = await requirePagePermission('/accounts', 'manage')
  if (!gate.ok) return gate.response
  if (gate.member.accountLevel !== 'founder') return forbiddenFounderOnly()

  try {
    const db = await getDbOrThrow()
    const profiles = await listActiveAgentAiProfiles(db)
    return NextResponse.json({ profiles }, { headers: HEADERS })
  } catch {
    return NextResponse.json(
      { error: 'Daftar Agent AI sementara tidak tersedia.' },
      { status: 503, headers: HEADERS },
    )
  }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: HEADERS })
  }
  const gate = await requirePagePermission('/accounts', 'manage')
  if (!gate.ok) return gate.response
  if (gate.member.accountLevel !== 'founder') return forbiddenFounderOnly()

  try {
    const raw = await readAuthJson(request, 16_384)
    const parsed = agentAiProfileMutationSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Konfigurasi izin Agent AI tidak valid.' },
        { status: 400, headers: HEADERS },
      )
    }

    const db = await getDbOrThrow()
    const body = parsed.data

    if (body.action === 'create') {
      const origin = new URL(request.url).origin
      const result = await createAgentAiProfile(
        db,
        {
          clientKind: body.clientKind,
          label: body.label,
          permissions: body.permissions,
          durationValue: body.durationValue,
        },
        origin,
      )
      return NextResponse.json(
        { ok: true, profile: result.profile, connectionUrl: result.connectionUrl },
        { status: 201, headers: HEADERS },
      )
    }

    if (body.action === 'update') {
      const updated = await updateAgentAiProfile(db, {
        id: body.id,
        permissions: body.permissions,
        durationValue: body.durationValue,
        label: body.label,
      })
      if (!updated) {
        return NextResponse.json(
          { error: 'Koneksi Agent AI tidak ditemukan atau sudah dicabut.' },
          { status: 404, headers: HEADERS },
        )
      }
      return NextResponse.json({ ok: true, profile: updated }, { headers: HEADERS })
    }

    const revoked = await revokeAgentAiProfile(db, body.id)
    if (!revoked) {
      return NextResponse.json(
        { error: 'Koneksi Agent AI tidak ditemukan.' },
        { status: 404, headers: HEADERS },
      )
    }
    return NextResponse.json({ ok: true, revoked: true }, { headers: HEADERS })
  } catch (err) {
    const message =
      err instanceof Error && err.message ? err.message : 'Gagal menyimpan pengaturan Agent AI.'
    return NextResponse.json({ error: message }, { status: 400, headers: HEADERS })
  }
}
