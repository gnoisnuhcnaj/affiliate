import { NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { contentObjectKey, extensionFor, validatePhoto } from '@/lib/photos'
import { r2Configured, uploadPhoto } from '@/lib/r2'
import { requireRole } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

/**
 * Stage one media image (carousel slide / reel cover) and return ONLY the
 * storage key — no DB row is created here. The row is written by POST /api/
 * photos once the whole form is valid, so failed registrations never leave
 * orphan library entries.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireRole('editor')
    if (!auth.ok) return auth.response

    if (!r2Configured()) {
      return NextResponse.json({ error: 'Object storage belum dikonfigurasi di server' }, { status: 503 })
    }
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
    const file = form.get('file')
    if (!(file instanceof File)) return NextResponse.json({ error: 'Tidak ada file media' }, { status: 400 })

    const validationError = validatePhoto(file.type, file.size)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = contentObjectKey(nanoid(), 'photo', extensionFor(file.type))
    await uploadPhoto(filename, buffer, file.type)
    return NextResponse.json({ filename }, { status: 201 })
  } catch (error) {
    console.error('POST uploads/photo failed:', error)
    return NextResponse.json({ error: 'Failed to upload media' }, { status: 500 })
  }
}
