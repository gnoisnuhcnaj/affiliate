import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { PLATFORM_CHIP_ORDER } from '@/lib/auto-schedule'

/**
 * POST /api/auto-schedule/ensure-row — make sure a queue row exists for one
 * platform of one Content, and hand back its id.
 *
 * Called when the operator opens a hand-made recording from a platform row that
 * has no queue row. `buildQueue` skips any platform the Content already has an
 * Unggahan for, because there is nothing left to schedule — but
 * `recordManualStage` is keyed on a row, so a Content posted by hand had
 * nowhere to record its LATER stages. The panel's Post button therefore did
 * nothing at all: the click found no row, and the handler returned (reported
 * 2026-09-27).
 *
 * Idempotent — an existing row is returned as-is, so a second press opens the
 * same recording rather than a second one.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    contentId?: unknown
    platform?: unknown
  } | null
  const contentId = typeof body?.contentId === 'string' ? body.contentId.trim() : ''
  const platform = typeof body?.platform === 'string' ? body.platform.trim() : ''

  if (!contentId) return NextResponse.json({ error: 'Content wajib diisi' }, { status: 400 })
  if (!(PLATFORM_CHIP_ORDER as readonly string[]).includes(platform)) {
    return NextResponse.json({ error: 'Platform tidak dikenal' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()
    const queueId = await ensureQueueRowForPlatform(
      db,
      contentId,
      platform as (typeof PLATFORM_CHIP_ORDER)[number],
    )
    if (!queueId) {
      // No Akun carries this Content's handle on that platform, so there is no
      // identity to record against. Said here rather than left to fail later as
      // a 400 from the save.
      return NextResponse.json(
        { error: 'Belum ada akun dengan username ini di platform tersebut' },
        { status: 400 },
      )
    }
    return NextResponse.json({ ok: true, queueId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyiapkan baris'
    console.error('POST auto-schedule/ensure-row failed:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
