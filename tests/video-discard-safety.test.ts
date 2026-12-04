import { describe, expect, it, vi } from 'vitest'
import { DELETE } from '@/app/api/videos/discard/route'
const storage = vi.hoisted(() => ({ remove: vi.fn() }))
vi.mock('@/lib/api-auth-middleware', () => ({ requirePagePermission: async () => ({ ok: true, member: { id: 'staff' } }) }))
vi.mock('@/lib/r2', () => ({ r2Configured: () => true, deletePhoto: storage.remove }))

describe('video discard safety', () => {
  it('does not delete untracked legacy or final Content objects', async () => {
    for (const key of ['legacy.mp4', 'contents/001-R/001-R_01_video.mp4']) {
      const response = await DELETE(new Request('http://localhost/api/videos/discard', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }))
      expect(response.status).toBe(403)
    }
    expect(storage.remove).not.toHaveBeenCalled()
  })
})
