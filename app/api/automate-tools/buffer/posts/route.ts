import { NextResponse } from 'next/server'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getDbOrThrow } from '@/db'
import { bufferAccountTarget } from '@/lib/buffer-readback'
import { readBufferPosts } from '@/lib/automate-tools/buffer'

export async function GET(request: Request) {
  const gate = await requirePagePermission('/accounts', 'view')
  if (!gate.ok) return gate.response
  const query = new URL(request.url).searchParams
  const accountId = query.get('accountId')
  const cursor = query.get('cursor') ?? undefined
  if (!accountId || accountId.length > 200 || (cursor?.length ?? 0) > 1024) return NextResponse.json({ error: 'Akun atau cursor tidak valid' }, { status: 400 })
  try {
    const target = await bufferAccountTarget(await getDbOrThrow(), accountId)
    const result = await readBufferPosts(target, { cursor, sentOnly: query.get('sent') === '1' })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Riwayat Buffer tidak dapat diperiksa — periksa akses channel dan koneksi' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
