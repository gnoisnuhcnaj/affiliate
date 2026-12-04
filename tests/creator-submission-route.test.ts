import { describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/freelance/submissions/route'
const mocks = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@/lib/creator-portal-auth', () => ({ checkCreatorPortalOrigin: () => null, requireCreatorPortal: async () => ({ ok: true, db: {}, identity: { id: 'owner' } }) }))
vi.mock('@/lib/creator-space-submissions', () => ({
  createSubmission: mocks.create,
  listSubmissions: vi.fn(),
  hasDuplicateDriveFile: async () => false,
  DuplicateDriveFileError: class DuplicateDriveFileError extends Error {},
  DRIVE_FILE_DUPLICATE_MESSAGE: 'duplicate',
}))
vi.mock('@/lib/drive-media-import', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/drive-media-import')>()),
  validateDriveSubmission: async () => {},
}))
describe('submission failure response', () => {
  it('does not expose database SQL or parameters', async () => {
    mocks.create.mockRejectedValue(new Error('Failed query: insert secret params: private-data'))
    const response = await POST(new Request('http://localhost/api/freelance/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: 'Brand', driveUrl: 'drive.google.com/file/d/FILE_ID_001/view' }) }))
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).not.toContain('private-data')
    expect(text).not.toContain('insert')
    expect(text).toContain('belum tersimpan')
  })
})
