import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { listMeasuredPosts } from '@/lib/api-performance'

export const dynamic = 'force-dynamic'

/** GET /api/uploaded/performance/checkpoints — numbers of every recent Unggahan at the same ages. */
export async function GET() {
  try {
    const gate = await requirePagePermission('/uploaded', 'view')
    if (!gate.ok) return gate.response
    return NextResponse.json({ posts: await listMeasuredPosts(await getDbOrThrow()) })
  } catch (error) {
    console.error('GET uploaded performance checkpoints failed:', error)
    return NextResponse.json({ error: 'Gagal memuat performa' }, { status: 500 })
  }
}
