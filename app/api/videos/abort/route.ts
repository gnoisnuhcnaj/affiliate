import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/api-auth-middleware'
import { abortVideoUpload } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/**
 * Cancel an in-flight multipart upload so no orphaned parts stay billed in
 * the bucket. Best-effort — called on upload failure or dialog cancel.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as { key?: string; uploadId?: string } | null
    if (!body?.key || !body.uploadId || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Payload abort tidak valid' }, { status: 400 })
    }
    await abortVideoUpload(body.key, body.uploadId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST videos/abort failed:', error)
    return NextResponse.json({ error: 'Failed to abort video upload' }, { status: 500 })
  }
}
