import { NextResponse } from 'next/server'
import { getPhoto, objectStorageConfigured } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

/** Proxy only from object storage; local files never mask missing bucket objects. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params
  const filename = key.join('/')
  if (!safePhotoFilename(filename)) return new NextResponse('invalid filename', { status: 400 })
  if (!objectStorageConfigured()) {
    return new NextResponse('Object storage belum dikonfigurasi di server', { status: 503 })
  }
  try {
    const photo = await getPhoto(filename)
    if (!photo) return new NextResponse('foto tidak ditemukan di storage', { status: 404 })
    return new NextResponse(photo.bytes.slice().buffer as ArrayBuffer, {
      headers: {
        'Content-Type': photo.contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return new NextResponse('Object storage tidak dapat dihubungi atau diakses', { status: 502 })
  }
}
