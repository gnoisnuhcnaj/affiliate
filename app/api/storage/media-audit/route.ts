import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { objectStorageConfigured, probeStorageObject } from '@/lib/r2'
import { auditMediaPage, readMediaInventory } from '@/lib/media-storage-audit'

export const dynamic = 'force-dynamic'
let running = false

/** Admin inspection only: SELECT references + bounded S3 HEAD; never repairs media. */
export async function GET(request: Request) {
  const auth = await requirePagePermission('/content', 'manage')
  if (!auth.ok) return auth.response
  const query = new URL(request.url).searchParams
  const rawLimit = query.get('limit') ?? '50'
  const cursor = query.get('cursor') ?? undefined
  if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100 || (cursor?.length ?? 0) > 1024) {
    return NextResponse.json({ error: 'Limit harus 1–100 dan cursor maksimal 1024 karakter' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  if (!objectStorageConfigured()) {
    return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  if (running) return NextResponse.json({ error: 'Audit sedang berjalan — ulangi setelah selesai' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } })
  running = true
  try {
    const db = await getDbOrThrow()
    const inventory = await readMediaInventory(db)
    const result = await auditMediaPage(inventory, { limit: Number(rawLimit), cursor }, probeStorageObject)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Audit media tidak dapat diselesaikan' }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
  } finally {
    running = false
  }
}
