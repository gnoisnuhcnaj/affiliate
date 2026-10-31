import { afterEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/creator-space/submissions/route'
import { PATCH } from '@/app/api/creator-space/submissions/[id]/route'
import { POST as legacyPost } from '@/app/api/freelance/submissions/route'
import { PATCH as legacyPatch } from '@/app/api/freelance/submissions/[id]/route'
import { DriveMediaValidationError } from '@/lib/drive-media-import'

const mocks = vi.hoisted(() => ({
  gate: vi.fn(),
  origin: vi.fn(),
  validate: vi.fn(),
  duplicate: vi.fn(),
  create: vi.fn(),
  revise: vi.fn(),
  list: vi.fn(),
  history: vi.fn(),
}))

vi.mock('@/lib/creator-portal-auth', () => ({ requireCreatorPortal: mocks.gate, checkCreatorPortalOrigin: mocks.origin }))
vi.mock('@/lib/creator-space-submissions', () => ({ createSubmission: mocks.create, reviseSubmission: mocks.revise, hasDuplicateDriveFile: mocks.duplicate, DuplicateDriveFileError: class DuplicateDriveFileError extends Error {}, DRIVE_FILE_DUPLICATE_MESSAGE: 'File Drive ini sudah digunakan pada kiriman lain.', listSubmissions: mocks.list, submissionHistory: mocks.history }))
vi.mock('@/lib/drive-media-import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/drive-media-import')>()
  return { ...actual, validateDriveSubmission: mocks.validate }
})

afterEach(() => {
  vi.clearAllMocks()
  mocks.duplicate.mockResolvedValue(false)
})

const driveUrl = 'https://drive.google.com/file/d/FILE_ID_001/view'
const context = { params: Promise.resolve({ id: 'submission' }) }
const postRequest = (url = driveUrl) => new Request('https://example.test/api/creator-space/submissions', {
  method: 'POST',
  headers: { origin: 'https://example.test', 'Content-Type': 'application/json' },
  body: JSON.stringify({ brand: 'Brand', driveUrl: url }),
})
const patchRequest = (url = driveUrl) => new Request('https://example.test/api/creator-space/submissions/submission', {
  method: 'PATCH',
  headers: { origin: 'https://example.test', 'Content-Type': 'application/json' },
  body: JSON.stringify({ driveUrl: url, expectedRevision: 1 }),
})

describe('Creator Space Drive validation routes', () => {
  it('passes explicit latest-version edits and rejects unknown edit modes', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    mocks.duplicate.mockResolvedValue(false)
    mocks.validate.mockResolvedValue({ kind: 'video', mime: 'video/mp4' })
    const request = (mode: string) => new Request('https://example.test/api/creator-space/submissions/submission', { method: 'PATCH', headers: { origin: 'https://example.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ driveUrl, brand: 'Other Brand', expectedRevision: 2, mode }) })
    expect((await PATCH(request('edit'), context)).status).toBe(200)
    expect(mocks.revise).toHaveBeenCalledWith({}, 'submission', 'owner', { driveUrl, brand: 'Other Brand', expectedRevision: 2, mode: 'edit' })
    expect((await PATCH(request('old-version'), context)).status).toBe(400)
  })

  it('checks portal auth before network access', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) })

    expect((await POST(postRequest())).status).toBe(401)
    expect((await PATCH(patchRequest(), context)).status).toBe(401)
    expect(mocks.validate).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.revise).not.toHaveBeenCalled()
  })

  it('rejects private/inaccessible POST before creating a submission', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    mocks.duplicate.mockResolvedValue(false)
    mocks.validate.mockRejectedValue(new DriveMediaValidationError('invalid', 'File Drive tidak dapat diakses secara publik atau format/ukuran medianya tidak didukung.'))

    const response = await POST(postRequest())
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: 'File Drive tidak dapat diakses secara publik atau format/ukuran medianya tidak didukung.' })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('rejects duplicate links before probing Drive for create and revise without exposing other submissions', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    mocks.duplicate.mockResolvedValue(true)

    const created = await POST(postRequest())
    expect(created.status).toBe(409)
    expect(await created.json()).toEqual({ error: 'File Drive ini sudah digunakan pada kiriman lain.' })
    const revised = await PATCH(patchRequest(), context)
    expect(revised.status).toBe(409)
    expect(await revised.json()).toEqual({ error: 'File Drive ini sudah digunakan pada kiriman lain.' })
    expect(mocks.duplicate).toHaveBeenNthCalledWith(1, {}, driveUrl)
    expect(mocks.duplicate).toHaveBeenNthCalledWith(2, {}, driveUrl, 'submission')
    expect(mocks.validate).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.revise).not.toHaveBeenCalled()
  })

  it('rejects invalid PATCH media before creating a revision and preserves legacy error DTO', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    mocks.validate.mockRejectedValue(new DriveMediaValidationError('invalid', 'File Drive tidak dapat diakses secara publik atau format/ukuran medianya tidak didukung.'))

    const canonical = await PATCH(patchRequest(), context)
    const legacy = await legacyPatch(patchRequest('https://drive.google.com/file/d/FILE_ID_002/view'), context)
    expect(canonical.status).toBe(422)
    expect(legacy.status).toBe(422)
    expect(await legacy.json()).toEqual({ error: 'File Drive tidak dapat diakses secara publik atau format/ukuran medianya tidak didukung.' })
    expect(mocks.revise).not.toHaveBeenCalled()
  })

  it('validates first, then preserves create/revise success contracts', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    const calls: string[] = []
    mocks.duplicate.mockResolvedValue(false)
    mocks.validate.mockImplementation(async () => { calls.push('validate') })
    mocks.create.mockImplementation(async () => { calls.push('create'); return { id: 'created' } })
    mocks.revise.mockImplementation(async () => { calls.push('revise') })

    const created = await POST(postRequest())
    expect(created.status).toBe(201)
    expect(await created.json()).toEqual({ id: 'created' })
    const revised = await PATCH(patchRequest(), context)
    expect(revised.status).toBe(200)
    expect(await revised.json()).toEqual({ ok: true })
    expect(calls).toEqual(['validate', 'create', 'validate', 'revise'])

    const oldRoute = await legacyPost(postRequest('https://drive.google.com/file/d/FILE_ID_003/view'))
    expect(oldRoute.status).toBe(201)
    expect(await oldRoute.json()).toEqual({ id: 'created' })
    mocks.validate.mockClear()
    mocks.revise.mockClear()
    const oldRevision = await legacyPatch(patchRequest('https://drive.google.com/file/d/FILE_ID_004/view'), context)
    expect(oldRevision.status).toBe(200)
    expect(await oldRevision.json()).toEqual({ ok: true })
    expect(mocks.validate).toHaveBeenCalledTimes(1)
    expect(mocks.revise).toHaveBeenCalledTimes(1)
  })

  it('maps timeout and client-abort validation failures without calling the service', async () => {
    mocks.origin.mockReturnValue(null)
    mocks.gate.mockResolvedValue({ ok: true, db: {}, identity: { id: 'owner' } })
    mocks.validate.mockRejectedValueOnce(new DriveMediaValidationError('timeout', 'Validasi Google Drive melewati batas waktu; coba lagi.'))
    mocks.validate.mockRejectedValueOnce(new DriveMediaValidationError('aborted', 'Request dibatalkan.'))

    expect((await POST(postRequest())).status).toBe(504)
    const cancelled = await POST(postRequest())
    expect(cancelled.status).toBe(499)
    expect(await cancelled.json()).toEqual({ error: 'Request dibatalkan.' })
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
