import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listDriveFolder } from '@/lib/drive-folder-list'
const source = 'https://drive.google.com/drive/folders/FOLDER_ID_001'
const first = { id: 'PHOTO_ID_001', name: '01-cover.jpg', mimeType: 'image/jpeg' }
const second = { id: 'VIDEO_ID_002', name: '02-demo.mp4', mimeType: 'video/mp4' }
beforeEach(() => vi.stubEnv('GOOGLE_DRIVE_API_KEY', 'synthetic-key'))
afterEach(() => vi.unstubAllEnvs())
describe('public Drive folder listing', () => {
  it('uses fixed official API, server header key and complete pagination before ordering', async () => {
    const network = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ files: [second], nextPageToken: 'page2' }))
      .mockResolvedValueOnce(Response.json({ files: [first] }))
    expect(await listDriveFolder(source, undefined, network)).toEqual([first, second])
    const [url, options] = network.mock.calls[0]
    expect(String(url)).toContain('https://www.googleapis.com/drive/v3/files?')
    expect(String(url)).not.toContain('synthetic-key')
    expect(new URL(String(url)).searchParams.get('q')).toBe("'FOLDER_ID_001' in parents and trashed = false")
    expect(options).toMatchObject({ headers: { 'X-Goog-Api-Key': 'synthetic-key' }, redirect: 'error', cache: 'no-store' })
    expect(new URL(String(network.mock.calls[1][0])).searchParams.get('pageToken')).toBe('page2')
  })
  it('fails closed without configuration, without scraping fallback', async () => {
    vi.stubEnv('GOOGLE_DRIVE_API_KEY', '')
    const network = vi.fn<typeof fetch>()
    await expect(listDriveFolder(source, undefined, network)).rejects.toThrow(/belum dikonfigurasi/)
    expect(network).not.toHaveBeenCalled()
  })
  it('never returns partial media for incomplete search or failed next page', async () => {
    await expect(listDriveFolder(source, undefined, vi.fn<typeof fetch>().mockResolvedValue(Response.json({ files: [first, second], incompleteSearch: true })))).rejects.toThrow(/dibaca lengkap/)
    const network = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ files: [first, second], nextPageToken: 'next' })).mockResolvedValueOnce(new Response('private', { status: 403 }))
    await expect(listDriveFolder(source, undefined, network)).rejects.toThrow(/dibaca lengkap/)
  })
  it('preserves actionable naming errors and suppresses provider details', async () => {
    await expect(listDriveFolder(source, undefined, vi.fn<typeof fetch>().mockResolvedValue(Response.json({ files: [first, { ...second, name: 'demo.mp4' }] })))).rejects.toThrow(/Penamaan/)
    await expect(listDriveFolder(source, undefined, vi.fn<typeof fetch>().mockRejectedValue(new Error('secret provider payload')))).rejects.not.toThrow(/secret/)
  })
  it('rejects cancelled requests and oversized responses', async () => {
    const controller = new AbortController(); controller.abort()
    const network = vi.fn<typeof fetch>()
    await expect(listDriveFolder(source, controller.signal, network)).rejects.toMatchObject({ reason: 'aborted' })
    expect(network).not.toHaveBeenCalled()
    await expect(listDriveFolder(source, undefined, vi.fn<typeof fetch>().mockResolvedValue(new Response('x'.repeat(1_048_577))))).rejects.toThrow(/dibaca lengkap/)
  })
})
