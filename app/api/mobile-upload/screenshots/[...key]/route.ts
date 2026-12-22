import { NextResponse } from 'next/server'
import { resolveSessionMember } from '@/lib/api-auth-middleware'
import { hasPagePermission } from '@/lib/pages'
import { getPhoto, objectStorageConfigured } from '@/lib/r2'

export const dynamic = 'force-dynamic'

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie',
} as const

const ALLOWED_SCREENSHOT_KEY_RE =
  /^(?:private\/mobile-screenshots|agent\/screenshots)\/[A-Za-z0-9_-]{1,200}\.(?:png|jpg|jpeg|webp)$/

function validateScreenshotKey(segments: string[]): string | null {
  if (segments.length !== 3) return null
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.trim() !== segment ||
        /[\\%?#\u0000-\u001f\u007f]/.test(segment),
    )
  ) {
    return null
  }
  const filename = segments.join('/')
  return ALLOWED_SCREENSHOT_KEY_RE.test(filename) ? filename : null
}

function applyPrivateHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Vary', 'Cookie')
  return response
}

/**
 * Authenticated proxy for failure screenshots.
 * - `private/mobile-screenshots/*` requires `/content` view permission.
 * - Legacy `agent/screenshots/*` allows `/content` view or `/auto-comment` view permission.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { member, response } = await resolveSessionMember()
  if (response) return applyPrivateHeaders(response)
  if (!member) {
    return new NextResponse('Unauthorized', { status: 401, headers: PRIVATE_HEADERS })
  }

  const canViewContent = hasPagePermission(member, '/content', 'view')
  const canViewAutoComment = hasPagePermission(member, '/auto-comment', 'view')
  if (!canViewContent && !canViewAutoComment) {
    return new NextResponse('Akses ditolak', { status: 403, headers: PRIVATE_HEADERS })
  }

  const { key } = await params
  const filename = validateScreenshotKey(key)
  if (!filename) {
    return new NextResponse('Screenshot tidak valid', { status: 400, headers: PRIVATE_HEADERS })
  }
  if (filename.startsWith('private/mobile-screenshots/') && !canViewContent) {
    return new NextResponse('Akses ditolak', { status: 403, headers: PRIVATE_HEADERS })
  }

  if (!objectStorageConfigured()) {
    return new NextResponse('Object storage belum dikonfigurasi di server', {
      status: 503,
      headers: PRIVATE_HEADERS,
    })
  }

  try {
    const photo = await getPhoto(filename)
    if (!photo) {
      return new NextResponse('Screenshot tidak ditemukan di storage', {
        status: 404,
        headers: PRIVATE_HEADERS,
      })
    }
    const contentType = /^image\/(?:png|jpeg|webp)$/i.test(photo.contentType)
      ? photo.contentType
      : 'application/octet-stream'
    return new NextResponse(photo.bytes.slice().buffer as ArrayBuffer, {
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': contentType,
      },
    })
  } catch {
    return new NextResponse('Object storage tidak dapat dihubungi atau diakses', {
      status: 502,
      headers: PRIVATE_HEADERS,
    })
  }
}
