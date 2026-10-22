import { NextResponse } from 'next/server'
import { getVideoStream, objectStorageConfigured } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

/**
 * Stream reel videos through the app instead of redirecting to the storage
 * provider's public domain (the *.r2.dev certificate is not dependable —
 * same reason as /photos). Range requests pass through so <video> can seek;
 * responses cache immutable since keys are nanoid-based and never change.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params
  const filename = key.join('/')
  if (!safePhotoFilename(filename) || !/\.(mp4|webm|mov)$/i.test(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }

  if (!objectStorageConfigured()) return new NextResponse('Object storage belum dikonfigurasi di server', { status: 503 })
  let video
  try {
    video = await getVideoStream(filename, request.headers.get('range'))
  } catch {
    return new NextResponse('Object storage tidak dapat dihubungi atau diakses', { status: 502 })
  }
  if (!video) return new NextResponse('video tidak ditemukan di storage', { status: 404 })

  const headers = new Headers({
    'Content-Type': video.contentType,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
  })
  if (video.contentLength !== undefined) headers.set('Content-Length', String(video.contentLength))
  if (video.contentRange) headers.set('Content-Range', video.contentRange)

  return new NextResponse(video.body, { status: video.contentRange ? 206 : 200, headers })
}
