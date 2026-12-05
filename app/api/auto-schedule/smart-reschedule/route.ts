import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { accounts } from '@/db/schema'
import { getQueueRow } from '@/lib/api-auto-schedule'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { normalizeUsername } from '@/lib/auto-schedule'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import { findNextAvailableDeviceSlot } from '@/lib/publication-scheduling'
import { listActiveDeviceScheduleEntries, scheduleTikTokCartJob } from '@/lib/tiktok-cart-scheduling'
import { getAccountDeviceSlotMap } from '@/lib/workspaces/device-account-slots'

/**
 * POST /api/auto-schedule/smart-reschedule — 1-click auto-reschedule for a failed/missed
 * content upload stage (`queueId`) or delayed TikTok cart job (`unggahanId`) into the
 * earliest collision-free WIB block on the bound Android device.
 */
export async function POST(request: Request) {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    queueId?: unknown
    expectedRevision?: unknown
    unggahanId?: unknown
  } | null

  const queueId = typeof body?.queueId === 'string' ? body.queueId.trim() : ''
  const unggahanId = typeof body?.unggahanId === 'string' ? body.unggahanId.trim() : ''
  const expectedRevision = typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined

  if (!queueId && !unggahanId) {
    return NextResponse.json({ error: 'queueId atau unggahanId wajib diisi' }, { status: 400 })
  }

  try {
    const db = await getDbOrThrow()

    if (unggahanId) {
      const result = await scheduleTikTokCartJob(db, { unggahanId })
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.statusCode ?? 400 })
      }
      return NextResponse.json(
        {
          ok: true,
          jobId: result.jobId,
          scheduledAt: result.scheduledAt,
          deviceName: result.deviceName,
        },
        { status: 202 },
      )
    }

    const row = await getQueueRow(db, queueId)
    if (!row) return NextResponse.json({ error: 'Baris antrean tidak ditemukan' }, { status: 404 })
    const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
    if (!account || account.archivedAt) {
      return NextResponse.json({ error: 'Akun tujuan tidak tersedia' }, { status: 400 })
    }

    const deviceSlot = (await getAccountDeviceSlotMap(db)).get(normalizeUsername(account.username)) ?? null
    const nextIso = deviceSlot
      ? findNextAvailableDeviceSlot(
          await listActiveDeviceScheduleEntries(db, deviceSlot.deviceId),
          account.username,
          { currentQueueId: queueId },
        )
      : new Date(Date.now() + 15 * 60_000).toISOString()

    const dispatched = await dispatchQueueMain(db, queueId, expectedRevision, nextIso)
    if (!dispatched.ok) {
      const status = /sedang diproses|sudah selesai|sudah berubah|bentrok/i.test(dispatched.error ?? '') ? 409 : 400
      return NextResponse.json({ error: dispatched.error }, { status })
    }

    return NextResponse.json(
      {
        ok: true,
        stage: dispatched.stage,
        scheduledAt: nextIso,
        deviceName: deviceSlot?.deviceName ?? null,
      },
      { status: 202 },
    )
  } catch (error) {
    console.error('POST /api/auto-schedule/smart-reschedule failed:', error)
    return NextResponse.json({ error: 'Gagal menjadwalkan ulang otomatis' }, { status: 500 })
  }
}
