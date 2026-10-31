import { NextResponse } from 'next/server'
import { requireCreatorPortal, checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { reviseSubmission, submissionHistory, hasDuplicateDriveFile, DuplicateDriveFileError, DRIVE_FILE_DUPLICATE_MESSAGE } from '@/lib/creator-space-submissions'
import { DriveMediaValidationError, validateDriveSubmission } from '@/lib/drive-media-import'

function driveValidationResponse(error: unknown) {
  if (!(error instanceof DriveMediaValidationError)) return null
  const status = error.reason === 'timeout' ? 504 : error.reason === 'aborted' ? 499 : 422
  return NextResponse.json({ error: error.message }, { status })
}
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  try { return NextResponse.json(await submissionHistory(gate.db, (await params).id, gate.identity.id), { headers: { 'Cache-Control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = checkCreatorPortalOrigin(request); if (denied) return denied
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  const body: { driveUrl?: unknown; expectedRevision?: unknown; brand?: unknown; mode?: unknown } | null = await request.json().catch(() => null)
  if (typeof body?.driveUrl !== 'string' || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) return NextResponse.json({ error: 'Link/versi revisi tidak valid' }, { status: 400 })
  if ((body.brand !== undefined && (typeof body.brand !== 'string' || !body.brand.trim())) || (body.mode !== undefined && body.mode !== 'edit' && body.mode !== 'revise')) return NextResponse.json({ error: 'Brand/aksi tidak valid' }, { status: 400 })
  try {
    if (await hasDuplicateDriveFile(gate.db, body.driveUrl, (await params).id)) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    await validateDriveSubmission(body.driveUrl, request.signal)
  } catch (error) {
    const validation = driveValidationResponse(error)
    if (validation) return validation
    throw error
  }
  try { await reviseSubmission(gate.db, (await params).id, gate.identity.id, { driveUrl: body.driveUrl, expectedRevision: body.expectedRevision, ...(typeof body.brand === 'string' ? { brand: body.brand } : {}), ...(body.mode === 'edit' || body.mode === 'revise' ? { mode: body.mode } : {}) }); return NextResponse.json({ ok: true }) }
  catch (error) {
    if (error instanceof DuplicateDriveFileError) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Revisi gagal' }, { status: 409 })
  }
}
