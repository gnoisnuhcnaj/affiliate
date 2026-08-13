import fs from 'node:fs'
import { NextResponse } from 'next/server'
import { photoAbsPath, safePhotoFilename } from '@/lib/photos'

export const dynamic = 'force-dynamic'

const TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (!safePhotoFilename(filename)) {
    return new NextResponse('invalid filename', { status: 400 })
  }
  const filePath = photoAbsPath(filename)
  if (!fs.existsSync(filePath)) {
    return new NextResponse('not found', { status: 404 })
  }
  const ext = filename.split('.').pop() ?? ''
  const contentType = TYPE_BY_EXT[ext] ?? 'application/octet-stream'
  const body = fs.readFileSync(filePath)
  return new NextResponse(body, { headers: { 'content-type': contentType } })
}
