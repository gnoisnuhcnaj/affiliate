import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import {
  getInternalInventoryPrefs,
  internalInventoryPrefsMutationSchema,
  mutateInternalInventoryPrefs,
} from '@/lib/internal-inventory-prefs'
import { canManageDeviceConnections } from '@/lib/pages'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

export async function GET() {
  const gate = await requirePagePermission('/accounts', 'view')
  if (!gate.ok) return gate.response
  try {
    const db = await getDbOrThrow()
    const prefs = await getInternalInventoryPrefs(db)
    return NextResponse.json({ prefs }, { headers: HEADERS })
  } catch {
    return NextResponse.json(
      { error: 'Preferensi tampilan perangkat sementara tidak tersedia' },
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
  if (!canManageDeviceConnections(gate.member)) {
    return NextResponse.json(
      { error: 'Akses koneksi perangkat ditolak' },
      { status: 403, headers: HEADERS },
    )
  }
  try {
    const raw = await readAuthJson(request, 4096)
    const parsed = internalInventoryPrefsMutationSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Permintaan pengaturan perangkat tidak valid' },
        { status: 400, headers: HEADERS },
      )
    }
    const db = await getDbOrThrow()
    const prefs = await mutateInternalInventoryPrefs(db, parsed.data)
    return NextResponse.json({ ok: true, prefs }, { headers: HEADERS })
  } catch {
    return NextResponse.json(
      { error: 'Gagal menyimpan pengaturan perangkat' },
      { status: 500, headers: HEADERS },
    )
  }
}
