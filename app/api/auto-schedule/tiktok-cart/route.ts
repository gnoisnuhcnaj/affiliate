import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { queueRefresh } from '@/lib/api-unggahan-metrics'
import { hasPagePermission } from '@/lib/pages'
import {
  batchScheduleTikTokCartJobs,
  cancelTikTokCartJob,
  listPendingTikTokCartItems,
  scheduleTikTokCartJob,
} from '@/lib/tiktok-cart-scheduling'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const contentGate = await requirePagePermission('/content', 'view')
    if (!contentGate.ok) {
      const uploadedGate = await requirePagePermission('/uploaded', 'view')
      if (!uploadedGate.ok) return contentGate.response
    }
    const db = await getDbOrThrow()
    const items = await listPendingTikTokCartItems(db)
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('GET /api/auto-schedule/tiktok-cart failed:', error)
    return NextResponse.json(
      { error: 'Gagal memuat antrean keranjang TikTok' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
}

export async function POST(request: Request) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const gate = await requirePagePermission('/content', 'view')
    if (!gate.ok) return gate.response
    const canEdit =
      hasPagePermission(gate.member, '/content', 'edit') ||
      hasPagePermission(gate.member, '/uploaded', 'edit')
    if (!canEdit) {
      return NextResponse.json({ error: 'Tidak memiliki izin menjadwalkan keranjang TikTok' }, { status: 403 })
    }

    const body = (await request.json().catch(() => null)) as
      | {
          action?: unknown
          unggahanId?: unknown
          unggahanIds?: unknown
          scheduledAt?: unknown
          jobId?: unknown
        }
      | null
    if (!body || typeof body.action !== 'string') {
      return NextResponse.json({ error: 'Payload tidak valid' }, { status: 400 })
    }

    const db = await getDbOrThrow()
    if (body.action === 'cancel') {
      const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : ''
      if (!jobId) return NextResponse.json({ error: 'jobId wajib diisi' }, { status: 400 })
      const res = await cancelTikTokCartJob(db, jobId)
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.statusCode })
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'schedule') {
      const unggahanId = typeof body.unggahanId === 'string' ? body.unggahanId.trim() : ''
      if (!unggahanId) return NextResponse.json({ error: 'unggahanId wajib diisi' }, { status: 400 })
      const scheduledAt = typeof body.scheduledAt === 'string' && body.scheduledAt.trim() ? body.scheduledAt : undefined
      const res = await scheduleTikTokCartJob(db, { unggahanId, scheduledAt })
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.statusCode ?? 400 })
      return NextResponse.json(res, { status: 202 })
    }

    if (body.action === 'batch_schedule') {
      if (!Array.isArray(body.unggahanIds)) {
        return NextResponse.json({ error: 'unggahanIds harus berupa daftar ID' }, { status: 400 })
      }
      const unggahanIds = body.unggahanIds
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean)
      const res = await batchScheduleTikTokCartJobs(db, { unggahanIds })
      return NextResponse.json(res, { status: res.ok ? 202 : (res.statusCode ?? 400) })
    }

    if (body.action === 'queue_metrics_sync') {
      const requested = Array.isArray(body.unggahanIds)
        ? body.unggahanIds
            .filter((value): value is string => typeof value === 'string')
            .map((value) => value.trim())
            .filter(Boolean)
        : []
      const pending = await listPendingTikTokCartItems(db)
      const pendingIds = new Set(pending.map((item) => item.unggahanId))
      const targetIds =
        requested.length > 0
          ? requested.filter((id) => pendingIds.has(id))
          : pending.map((item) => item.unggahanId)
      if (targetIds.length > 0) {
        await queueRefresh(db, targetIds)
      }
      return NextResponse.json({ ok: true, queuedCount: targetIds.length })
    }

    return NextResponse.json({ error: 'Aksi tidak dikenal' }, { status: 400 })
  } catch (error) {
    console.error('POST /api/auto-schedule/tiktok-cart failed:', error)
    return NextResponse.json({ error: 'Gagal memproses jadwal keranjang TikTok' }, { status: 500 })
  }
}
