import { NextResponse } from 'next/server'
import { requireCreatorPortal, checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { createSubmission, hasDuplicateDriveFile, DuplicateDriveFileError, DRIVE_FILE_DUPLICATE_MESSAGE, listSubmissions } from '@/lib/creator-space-submissions'
import { DriveMediaValidationError, validateDriveSubmission } from '@/lib/drive-media-import'

function driveValidationResponse(error: unknown) {
  if (!(error instanceof DriveMediaValidationError)) return null
  const status = error.reason === 'timeout' ? 504 : error.reason === 'aborted' ? 499 : 422
  return NextResponse.json({ error: error.message }, { status })
}

export async function GET(request: Request) {
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const offset = Number(new URL(request.url).searchParams.get('offset') ?? '0')
  if (!Number.isSafeInteger(offset) || offset < 0) return NextResponse.json({ error: 'Pagination tidak valid' }, { status: 400 })
  return NextResponse.json({ submissions: await listSubmissions(gate.db, { ownerId: gate.identity.id, limit: 100, offset, viewer: { kind: 'creator', id: gate.identity.id } }) }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  const denied = checkCreatorPortalOrigin(request); if (denied) return denied
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  const body: { title?: unknown; brand?: unknown; completedOn?: unknown; driveUrl?: unknown } | null = await request.json().catch(() => null)
  if ((body?.title !== undefined && typeof body.title !== 'string') || typeof body?.brand !== 'string' || (body.completedOn !== undefined && typeof body.completedOn !== 'string') || typeof body.driveUrl !== 'string') return NextResponse.json({ error: 'Isi seluruh field kiriman' }, { status: 400 })
  try {
    if (await hasDuplicateDriveFile(gate.db, body.driveUrl)) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    await validateDriveSubmission(body.driveUrl, request.signal)
  } catch (error) {
    const validation = driveValidationResponse(error)
    if (validation) return validation
    throw error
  }
  try { const row = await createSubmission(gate.db, gate.identity.id, { title: typeof body.title === 'string' ? body.title : undefined, brand: body.brand, completedOn: typeof body.completedOn === 'string' ? body.completedOn : undefined, driveUrl: body.driveUrl }); return NextResponse.json({ id: row.id }, { status: 201 }) }
  catch (error) {
    if (error instanceof DuplicateDriveFileError) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    // Database failures contain SQL and parameters; never return them to the client.
    if (error instanceof Error && error.message.startsWith('Failed query:')) {
      return NextResponse.json({ error: 'Kiriman belum tersimpan. Server perlu diperbarui; hubungi admin. Untuk development lokal, restart pnpm dev agar migrasi berjalan.' }, { status: 503 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Kiriman tidak dapat disimpan' }, { status: 400 })
  }
}
