import { NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { getPhoto } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

/**
 * Serve photos through the app instead of redirecting to the storage
 * provider's public domain: the R2 public domain (*.r2.dev) ships a
 * Cloudflare-managed TLS certificate that can expire without us being able
 * to renew it, so it is not dependable as a user-facing origin. The app's
 * own domain is.
 *
 * Note: this proxy is why an expired r2.dev certificate did not break the
 * dashboard — only the agent, which fetches S3_PUBLIC_URL directly.
 *
 * Dev mode: serves directly from local photos/ folder (fast testing)
 * Prod mode: serves from S3-compatible storage via proxy
 */
export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params

  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }

  // Development: serve from local disk directly (no R2 dependency)
  const isDev = process.env.NODE_ENV === 'development' || !process.env.S3_ENABLED
  const localPath = path.join(process.cwd(), 'photos', filename)

  if (isDev && fs.existsSync(localPath)) {
    try {
      const fileBuffer = fs.readFileSync(localPath)
      const ext = filename.split('.').pop()?.toLowerCase() ?? ''
      const contentType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
                         ext === 'png' ? 'image/png' :
                         ext === 'webp' ? 'image/webp' : 'application/octet-stream'

      return new NextResponse(fileBuffer, {
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=3600, immutable',
        },
      })
    } catch (error) {
      console.error('Local photo read error:', error)
      return new NextResponse('file access error', { status: 500 })
    }
  }

  // Production / fallback: serve from R2/S3 storage
  const photo = await getPhoto(filename)
  if (!photo) {
    return new NextResponse('foto tidak ditemukan di storage', { status: 404 })
  }

  return new NextResponse(photo.bytes.slice().buffer as ArrayBuffer, {
    headers: {
      'Content-Type': photo.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
