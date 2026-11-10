import { NextResponse } from 'next/server'
import { requireCreatorPortal, checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { reviseSubmission, submissionHistory, hasDuplicateDriveFile, DuplicateDriveFileError, DRIVE_FILE_DUPLICATE_MESSAGE } from '@/lib/creator-space-submissions'
import { DriveMediaValidationError, validateDriveSubmission } from '@/lib/drive-media-import'
import { creatorSpaceHistoryResponse } from '@/lib/creator-space-media-response'
import { driveFolderId } from '@/lib/drive-folder'
import { DriveFolderConfigurationError } from '@/lib/drive-folder-list'
import { prepareDriveFolderSnapshot, CreatorSpaceSnapshotUnavailableError } from '@/lib/creator-space-submission-media'
import type { CreatorSpaceMediaSnapshot } from '@/lib/creator-space-types'
import { parseCreatorSpaceMediaLinks } from '@/lib/creator-space-media-links'
import { prepareDriveLinksSnapshot } from '@/lib/creator-space-prepare-links'

export const maxDuration = 300

function driveValidationResponse(error: unknown) {
  if (!(error instanceof DriveMediaValidationError)) return null
  const status = error.reason === 'timeout' ? 504 : error.reason === 'aborted' ? 499 : 422
  return NextResponse.json({ error: error.message }, { status })
}
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  try { const id = (await params).id; return NextResponse.json(creatorSpaceHistoryResponse(await submissionHistory(gate.db, id, gate.identity.id), id, 'creator'), { headers: { 'Cache-Control': 'no-store' } }) }
  catch { return NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 }) }
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = checkCreatorPortalOrigin(request); if (denied) return denied
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  const body: { driveUrl?: unknown; expectedRevision?: unknown; brand?: unknown; mode?: unknown; mediaLinks?: unknown; mediaFormat?: unknown } | null = await request.json().catch(() => null)
  if (!body || (body.mediaLinks === undefined && typeof body.driveUrl !== 'string') || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) return NextResponse.json({ error: 'Link/versi revisi tidak valid' }, { status: 400 })
  if ((body.brand !== undefined && (typeof body.brand !== 'string' || !body.brand.trim())) || (body.mode !== undefined && body.mode !== 'edit' && body.mode !== 'revise')) return NextResponse.json({ error: 'Brand/aksi tidak valid' }, { status: 400 })
  let explicit: ReturnType<typeof parseCreatorSpaceMediaLinks> | undefined
  try { if (body.mediaLinks !== undefined) explicit = parseCreatorSpaceMediaLinks(body.mediaFormat, body.mediaLinks) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Media tidak valid' }, { status: 400 }) }
  const driveUrl = explicit?.links[0] ?? body.driveUrl as string
  let mediaSnapshot: CreatorSpaceMediaSnapshot | undefined
  try {
    // Authorize this submission and version before folder network/storage work.
    if (explicit || driveFolderId(driveUrl)) {
      const history = await submissionHistory(gate.db, (await params).id, gate.identity.id).catch(() => null)
      if (!history) return NextResponse.json({ error: 'Kiriman tidak ditemukan' }, { status: 404 })
      if (history.submission.status === 'approved' || ((body.mode ?? 'revise') === 'revise' && history.submission.status !== 'rejected') || history.submission.revision !== body.expectedRevision) return NextResponse.json({ error: 'Kiriman berubah atau tidak dapat diedit. Muat ulang.' }, { status: 409 })
    }
    if (await hasDuplicateDriveFile(gate.db, driveUrl, (await params).id)) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    if (explicit) mediaSnapshot = await prepareDriveLinksSnapshot(gate.db, gate.identity.id, explicit.links, explicit.format, request.signal, (await params).id)
    else if (driveFolderId(driveUrl)) mediaSnapshot = await prepareDriveFolderSnapshot(gate.db, gate.identity.id, driveUrl, request.signal, (await params).id)
    else await validateDriveSubmission(driveUrl, request.signal)
  } catch (error) {
    if (error instanceof DuplicateDriveFileError) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    if (error instanceof DriveFolderConfigurationError || error instanceof CreatorSpaceSnapshotUnavailableError) return NextResponse.json({ error: error.message }, { status: 503 })
    const validation = driveValidationResponse(error)
    if (validation) return validation
    throw error
  }
  try { await reviseSubmission(gate.db, (await params).id, gate.identity.id, { driveUrl, expectedRevision: body.expectedRevision, ...(typeof body.brand === 'string' ? { brand: body.brand } : {}), ...(body.mode === 'edit' || body.mode === 'revise' ? { mode: body.mode } : {}), ...(mediaSnapshot ? { mediaSnapshot } : {}) }); return NextResponse.json({ ok: true }) }
  catch (error) {
    if (error instanceof DuplicateDriveFileError) return NextResponse.json({ error: DRIVE_FILE_DUPLICATE_MESSAGE }, { status: 409 })
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Revisi gagal' }, { status: 409 })
  }
}
