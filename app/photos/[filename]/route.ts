import { NextResponse } from 'next/server'
import { getPhoto } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

/**
 * Proxy photos through the app instead of redirecting to the storage
 * provider's public domain: the provider domain (r2.dev) is blocked or
 * unstable on Indonesian networks, but the app's own domain is not.
 * Filenames are content-addressed, so the response is cached immutably —
 * the browser fetches each photo once and never re-fetches it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  const photo = await getPhoto(filename)
  if (!photo) {
    return new NextResponse('foto tidak ditemukan di storage', { status: 404 })
  }
  // Copy into a plain ArrayBuffer: the SDK's Uint8Array<ArrayBufferLike>
  // generic does not satisfy the BodyInit union in this TS lib.
  return new NextResponse(photo.bytes.slice().buffer as ArrayBuffer, {
    headers: {
      'Content-Type': photo.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
