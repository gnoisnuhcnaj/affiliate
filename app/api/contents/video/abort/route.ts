import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth-middleware'
import { abortVideoUpload } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/**
 * Cancel an in-flight multipart upload so no orphaned parts stay billed in
 * the bucket. Best-effort — called on upload failure or dialog cancel.
 */
export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { key?: string; uploadId?: string } | null
    if (!body?.key || !body.uploadId || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Payload abort tidak valid' }, { status: 400 })
    }
    await abortVideoUpload(body.key, body.uploadId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST contents/video/abort failed:', error)
    return NextResponse.json({ error: 'Failed to abort video upload' }, { status: 500 })
  }
}
