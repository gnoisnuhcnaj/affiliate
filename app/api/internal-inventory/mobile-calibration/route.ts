import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { canManageDeviceConnections } from '@/lib/pages'
import {
  CALIBRATION_PLATFORM_SCHEMA,
  CALIBRATION_ROLE_SCHEMA,
  platformCalibrationBehaviorSchema,
} from '@/connector/protocol/mobile-calibration'
import {
  getMobileCalibrationOverview,
  resetMobileCalibrationPlatform,
  updateMobileCalibrationPlatform,
} from '@/lib/mobile-calibration-server'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

const postSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('reset'),
    platform: z.union([CALIBRATION_PLATFORM_SCHEMA, z.literal('all')]),
    role: CALIBRATION_ROLE_SCHEMA.optional(),
  }),
  z.strictObject({
    action: z.literal('update_behavior'),
    platform: CALIBRATION_PLATFORM_SCHEMA,
    behavior: platformCalibrationBehaviorSchema,
    notes: z.string().trim().max(500).optional(),
  }),
])

export async function GET() {
  const gate = await requirePagePermission('/accounts', 'view')
  if (!gate.ok) return gate.response
  try {
    const db = await getDbOrThrow()
    const overview = await getMobileCalibrationOverview(db)
    return NextResponse.json(
      {
        version: overview.calibration.version,
        updatedAt: overview.calibration.updatedAt ?? null,
        summary: overview.summary,
        platforms: overview.calibration.platforms,
      },
      { headers: HEADERS },
    )
  } catch {
    return NextResponse.json(
      { error: 'Status kalibrasi layar sementara tidak tersedia' },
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
    const raw = await readAuthJson(request, 8192)
    const parsed = postSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Permintaan reset kalibrasi tidak valid' },
        { status: 400, headers: HEADERS },
      )
    }
    const db = await getDbOrThrow()
    const result =
      parsed.data.action === 'update_behavior'
        ? await updateMobileCalibrationPlatform(db, {
            platform: parsed.data.platform,
            mode: 'merge',
            behavior: parsed.data.behavior,
            ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
            updatedBy: gate.member.name,
          })
        : await resetMobileCalibrationPlatform(db, {
            platform: parsed.data.platform,
            ...(parsed.data.role ? { role: parsed.data.role } : {}),
          })
    return NextResponse.json(
      {
        ok: true,
        version: result.calibration.version,
        updatedAt: result.calibration.updatedAt ?? null,
        summary: result.summary,
        platforms: result.calibration.platforms,
      },
      { headers: HEADERS },
    )
  } catch {
    return NextResponse.json(
      { error: 'Gagal mereset kalibrasi layar ke bawaan' },
      { status: 500, headers: HEADERS },
    )
  }
}
