import { NextResponse } from 'next/server'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getDbOrThrow } from '@/db'
import { bufferAccountTarget } from '@/lib/buffer-readback'
import { readBufferMetrics } from '@/lib/automate-tools/buffer'

export async function GET(request: Request, { params }: { params: Promise<{ postId: string }> }) {
  const gate = await requirePagePermission('/accounts', 'view')
  if (!gate.ok) return gate.response
  const accountId = new URL(request.url).searchParams.get('accountId')
  const { postId } = await params
  if (!accountId || accountId.length > 200 || !postId || postId.length > 200) return NextResponse.json({ error: 'Akun atau post tidak valid' }, { status: 400 })
  try {
    const target = await bufferAccountTarget(await getDbOrThrow(), accountId)
    return NextResponse.json(await readBufferMetrics(target, postId), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Insight Buffer tidak dapat diperiksa — periksa personal key/izin insightsRead, channel, dan koneksi' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
