import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/freelance-review/[id]/import-media/route'
import { POST as register } from '@/app/api/freelance-review/[id]/register-content/route'
import { deriveOverviewPermissions, type OverviewMember } from '@/lib/overview'

const mocks = vi.hoisted(() => ({ gate: vi.fn(), status: vi.fn(), stage: vi.fn(), register: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: mocks.gate }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => ({}) }))
vi.mock('@/lib/creator-space-content-import', () => ({ getCreatorSpaceMediaStatus: mocks.status, stageCreatorSpaceMedia: mocks.stage, registerCreatorSpaceContent: mocks.register }))
const context = { params: Promise.resolve({ id: 'source' }) }
const request = (body: unknown) => new Request('http://localhost/api/freelance-review/source/import-media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => { vi.clearAllMocks(); mocks.gate.mockResolvedValue({ ok: true }); mocks.status.mockResolvedValue({ status: 'idle' }); mocks.stage.mockResolvedValue({ status: 'ready', attemptId: 'attempt', kind: 'photo', previewUrl: '/photos/owned.jpg' }) })

describe('staged import API', () => {
  it('reads status without triggering upload and disables caching', async () => {
    const response = await GET(new Request('http://localhost/api/freelance-review/source/import-media?expectedRevision=2'), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.stage).not.toHaveBeenCalled()
    expect(mocks.status).toHaveBeenCalledWith({}, 'source', 2)
  })
  it('requires Manage Creator Space for both transfer and registration, plus Edit Content', async () => {
    mocks.gate.mockImplementation(async (page: string, permission: string) => page === '/creator-space' && permission === 'manage' ? { ok: false, response: new Response(null, { status: 403 }) } : { ok: true })
    expect((await POST(request({ expectedRevision: 2 }), context)).status).toBe(403)
    expect((await register(request({ attemptId: 'a', expectedRevision: 2, productIds: ['p'], picMemberId: 'pic', creationMethod: 're_edit_asset' }), context)).status).toBe(403)
    expect(mocks.stage).not.toHaveBeenCalled(); expect(mocks.register).not.toHaveBeenCalled()
    mocks.gate.mockResolvedValue({ ok: true })
    await POST(request({ expectedRevision: 2 }), context)
    expect(mocks.gate).toHaveBeenCalledWith('/content', 'edit')
  })
  it('requires fresh admin authorization', async () => {
    mocks.gate.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) })
    expect((await POST(request({ expectedRevision: 2 }), context)).status).toBe(403)
    expect((await GET(new Request('http://localhost/?expectedRevision=2'), context)).status).toBe(403)
    expect(mocks.stage).not.toHaveBeenCalled()
  })
  it('accepts staging without registration fields and ignores client storage/source values', async () => {
    expect((await POST(request({ expectedRevision: 2, objectKey: 'untrusted', driveUrl: 'https://example.test' }), context)).status).toBe(200)
    expect(mocks.stage).toHaveBeenCalledWith({}, 'source', 2)
  })
  it('rejects malformed revisions and registration without attemptId', async () => {
    expect((await POST(request({ expectedRevision: -1 }), context)).status).toBe(400)
    expect((await register(request({ expectedRevision: 2, productIds: ['p'], picMemberId: 'pic', creationMethod: 're_edit_asset' }), context)).status).toBe(400)
    expect(mocks.register).not.toHaveBeenCalled()
  })
  it('reports unavailable storage distinctly', async () => {
    mocks.stage.mockRejectedValue(new Error('Object storage belum dikonfigurasi'))
    expect((await POST(request({ expectedRevision: 2 }), context)).status).toBe(503)
  })
})

describe('deriveOverviewPermissions creatorLibrary gate', () => {
  it('denies creatorLibrary when staff has Edit Content and Edit Creator Space while keeping creatorSpace true', () => {
    const member: OverviewMember = {
      role: 'editor',
      allowedPages: null,
      accountLevel: 'user',
      pagePermissions: { '/content': 'edit', '/creator-space': 'edit' },
    }
    const permissions = deriveOverviewPermissions(member)
    expect(permissions.creatorLibrary).toBe(false)
    expect(permissions.creatorSpace).toBe(true)
  })

  it('allows creatorLibrary when staff has Edit Content and Manage Creator Space', () => {
    const member: OverviewMember = {
      role: 'editor',
      allowedPages: null,
      accountLevel: 'user',
      pagePermissions: { '/content': 'edit', '/creator-space': 'manage' },
    }
    const permissions = deriveOverviewPermissions(member)
    expect(permissions.creatorLibrary).toBe(true)
  })

  it('denies creatorLibrary when staff has View Content and Manage Creator Space', () => {
    const member: OverviewMember = {
      role: 'viewer',
      allowedPages: null,
      accountLevel: 'user',
      pagePermissions: { '/content': 'view', '/creator-space': 'manage' },
    }
    const permissions = deriveOverviewPermissions(member)
    expect(permissions.creatorLibrary).toBe(false)
  })
})
