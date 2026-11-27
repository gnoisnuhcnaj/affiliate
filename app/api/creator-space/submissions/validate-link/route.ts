import { reserveCreatorDriveChecks, DriveProbeBusyError } from '@/lib/creator-drive-limits'
import { NextResponse } from 'next/server'
import { requireCreatorPortal, checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { readAuthJson } from '@/lib/auth/request-security'
import { canonicalDriveFileUrl } from '@/lib/creator-space-types'
import { hasDuplicateDriveFile, submissionHistory } from '@/lib/creator-space-submissions'
import { validateDriveSubmission, DriveMediaValidationError } from '@/lib/drive-media-import'

export async function POST(request: Request) {
  const denied = checkCreatorPortalOrigin(request); if (denied) return denied
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  const body = await readAuthJson(request) as { url?: unknown; format?: unknown; submissionId?: unknown } | null
  if (!body || !['auto', 'single_photo', 'reel', 'carousel'].includes(String(body.format))) return NextResponse.json({ error: 'Format tidak valid' }, { status: 400 })
  let url: string
  try { url = canonicalDriveFileUrl(body.url) } catch { return NextResponse.json({ error: 'Gunakan link file Google Drive publik, bukan folder.' }, { status: 400 }) }
  let exclude: string | undefined
  if (body.submissionId !== undefined) {
    if (typeof body.submissionId !== 'string') return NextResponse.json({ error: 'Kiriman tidak valid' }, { status: 400 })
    try { await submissionHistory(gate.db, body.submissionId, gate.identity.id); exclude = body.submissionId }
    catch { return NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
  }
  try {
    if (!await reserveCreatorDriveChecks(gate.db, gate.identity.id)) return NextResponse.json({ error: 'Terlalu banyak pemeriksaan link. Coba lagi dalam satu menit.' }, { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } })
    if (await hasDuplicateDriveFile(gate.db, url, exclude)) return NextResponse.json({ error: 'File ini sudah digunakan pada kiriman lain.' }, { status: 409 })
    const media = await validateDriveSubmission(url, request.signal)
    if ((body.format === 'single_photo' && media.kind !== 'photo') || (body.format === 'reel' && media.kind !== 'video')) return NextResponse.json({ error: body.format === 'reel' ? 'Reel harus berupa video.' : 'Single Photo harus berupa foto.' }, { status: 422 })
    return NextResponse.json({ ok: true, kind: media.kind }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof DriveProbeBusyError) return NextResponse.json({ error: error.message }, { status: 503, headers: { 'Retry-After': '2', 'Cache-Control': 'no-store' } })
    if (error instanceof DriveMediaValidationError) return NextResponse.json({ error: error.message }, { status: error.reason === 'timeout' ? 504 : error.reason === 'aborted' ? 499 : 422 })
    return NextResponse.json({ error: 'Link belum dapat diperiksa. Coba lagi.' }, { status: 503 })
  }
}
