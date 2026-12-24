import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { accounts, autoScheduleStages } from '@/db/schema'
import { getQueueRow } from '@/lib/api-auto-schedule'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { accountIdentityKey } from '@/lib/auto-schedule'
import { dispatchQueueComment, dispatchQueueMain } from '@/lib/provider-dispatch'
import { findNextAvailableDeviceSlot } from '@/lib/publication-scheduling'
import { listActiveDeviceScheduleEntries, scheduleTikTokCartJob } from '@/lib/tiktok-cart-scheduling'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from '@/lib/workspaces/device-account-slots'

/**
 * POST /api/auto-schedule/smart-reschedule — 1-click auto-reschedule for a failed/missed
 * content upload stage (`queueId`) or delayed TikTok cart job (`unggahanId`) into the
 * earliest collision-free WIB block on the bound Android device.
 */
export async function POST(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as {
    queueId?: unknown
    kind?: unknown
    expectedRevision?: unknown
    unggahanId?: unknown
  } | null

  const queueId = typeof body?.queueId === 'string' ? body.queueId.trim() : ''
  const requestedKind =
    body?.kind === 'comment' ? 'comment' : body?.kind === 'main' ? 'main' : undefined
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

    const stages = await db
      .select({ kind: autoScheduleStages.kind, status: autoScheduleStages.status })
      .from(autoScheduleStages)
      .where(eq(autoScheduleStages.queueId, queueId))
    const mainStage = stages.find((s) => s.kind === 'main')
    const commentStage = stages.find((s) => s.kind === 'comment')
    const effectiveKind =
      requestedKind ??
      (mainStage?.status === 'completed' &&
      (commentStage?.status === 'failed' || commentStage?.status === 'pending')
        ? 'comment'
        : 'main')

    const deviceSlot = lookupDeviceSlot(await getAccountDeviceSlotMap(db), {
      id: account.id,
      platform: row.platform,
      username: account.username,
    })
    const nextIso = deviceSlot
      ? findNextAvailableDeviceSlot(
          await listActiveDeviceScheduleEntries(db, deviceSlot.deviceId),
          accountIdentityKey(account),
          { currentQueueId: effectiveKind === 'comment' ? `comment:${queueId}` : queueId },
        )
      : new Date(Date.now() + 15 * 60_000).toISOString()

    const dispatched =
      effectiveKind === 'comment'
        ? await dispatchQueueComment(db, queueId, expectedRevision, nextIso)
        : await dispatchQueueMain(db, queueId, expectedRevision, nextIso)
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
