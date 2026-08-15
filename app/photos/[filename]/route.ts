import { NextResponse } from 'next/server'
import { photoPublicUrl } from '@/lib/r2'
import { safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  return NextResponse.redirect(photoPublicUrl(filename))
}
