import { reserveCreatorDriveChecks } from '@/lib/creator-drive-limits'
import { NextResponse } from 'next/server'
import { requireCreatorPortal, checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { readAuthJson } from '@/lib/auth/request-security'
import { listDriveFolder, DriveFolderConfigurationError } from '@/lib/drive-folder-list'
import { validateDriveSubmission, DriveMediaValidationError } from '@/lib/drive-media-import'

export async function POST(request: Request) {
  const denied = checkCreatorPortalOrigin(request)
  if (denied) return denied
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const body = await readAuthJson(request)
  if (!body || typeof body !== 'object' || !('driveUrl' in body) || typeof body.driveUrl !== 'string') return NextResponse.json({ error: 'Link folder Google Drive wajib diisi.' }, { status: 400 })
  try {
    if (!await reserveCreatorDriveChecks(gate.db, gate.identity.id)) return NextResponse.json({ error: 'Terlalu banyak pemeriksaan. Coba lagi dalam satu menit.' }, { status: 429, headers: { 'Retry-After': '60' } })
    const files = await listDriveFolder(body.driveUrl, request.signal)
    if (!await reserveCreatorDriveChecks(gate.db, gate.identity.id, files.length)) return NextResponse.json({ error: 'Terlalu banyak pemeriksaan. Coba lagi dalam satu menit.' }, { status: 429, headers: { 'Retry-After': '60' } })
    const media = []
    for (const file of files) {
      const sourceUrl = `https://drive.google.com/file/d/${file.id}/view`
      const validated = await validateDriveSubmission(sourceUrl, request.signal)
      media.push({ name: file.name, kind: validated.kind, url: sourceUrl.replace(/\/view$/, '/preview'), sourceUrl })
    }
    return NextResponse.json({ media }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof DriveFolderConfigurationError) return NextResponse.json({ error: error.message }, { status: 503 })
    if (error instanceof DriveMediaValidationError) return NextResponse.json({ error: error.message }, { status: error.reason === 'timeout' ? 504 : error.reason === 'aborted' ? 499 : 422 })
    return NextResponse.json({ error: 'Folder belum dapat diperiksa. Coba lagi.' }, { status: 502 })
  }
}
