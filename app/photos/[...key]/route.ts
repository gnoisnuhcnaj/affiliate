import { NextResponse } from 'next/server'
import { getPhoto, objectStorageConfigured } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const

function isPrivatePhotoNamespace(filename: string): boolean {
  const lower = filename.toLowerCase()
  return (
    lower === 'private' ||
    lower.startsWith('private/') ||
    lower === 'agent/screenshots' ||
    lower.startsWith('agent/screenshots/')
  )
}

/** Proxy only from object storage; local files never mask missing bucket objects. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params
  if (
    key.length === 0 ||
    key.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.trim() !== segment ||
        /[\\%?#\u0000-\u001f\u007f]/.test(segment),
    )
  ) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  const filename = key.join('/')
  // Block both legacy `agent/screenshots/` and new `private/` prefixes on the public route.
  if (isPrivatePhotoNamespace(filename)) {
    return new NextResponse('foto tidak ditemukan', { status: 404, headers: NO_STORE_HEADERS })
  }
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
