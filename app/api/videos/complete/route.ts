import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/api-auth-middleware'
import { completeVideoUpload } from '@/lib/r2'
import { safeVideoKey } from '@/lib/video-upload'

export const dynamic = 'force-dynamic'

/** Seal a multipart upload after all parts are PUT. Returns the storage key. */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as
      | { key?: string; uploadId?: string; parts?: Array<{ partNumber?: number; etag?: string }> }
      | null
    if (!body?.key || !body.uploadId || !safeVideoKey(body.key)) {
      return NextResponse.json({ error: 'Payload complete tidak valid' }, { status: 400 })
    }
    const parts = (body.parts ?? [])
      .filter((p): p is { partNumber: number; etag: string } =>
        typeof p.partNumber === 'number' && Number.isInteger(p.partNumber) && p.partNumber >= 1 && typeof p.etag === 'string' && p.etag.length > 0,
      )
      .map((p) => ({ ETag: p.etag, PartNumber: p.partNumber }))
      .sort((a, b) => a.PartNumber - b.PartNumber)
    if (parts.length === 0 || parts.length > 10000) {
      return NextResponse.json({ error: 'Daftar part tidak valid' }, { status: 400 })
    }

    try {
      await completeVideoUpload(body.key, body.uploadId, parts)
    } catch (error) {
      console.error('CompleteMultipartUpload rejected:', error)
      return NextResponse.json({ error: 'Provider menolak penyelesaian upload' }, { status: 400 })
    }
    return NextResponse.json({ filename: body.key }, { status: 201 })
  } catch (error) {
    console.error('POST videos/complete failed:', error)
    return NextResponse.json({ error: 'Failed to complete video upload' }, { status: 500 })
  }
}
