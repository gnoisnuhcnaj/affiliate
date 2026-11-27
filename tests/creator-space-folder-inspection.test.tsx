// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CreatorSpaceFolderInspection } from '@/components/creator-space-folder-inspection'
vi.mock('@/components/creator-space-media-preview', () => ({ CreatorSpaceMediaPreview: ({ media }: { media: { name: string }[] }) => <div>{media.map(item => item.name).join(', ')}</div> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
describe('folder inspection before submission', () => {
  it('shows ordered preview and only marks inspected URL ready after server validation', async () => {
    const onReady = vi.fn()
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ media: [{ name: '01-cover.jpg', kind: 'photo', url: '/preview/1' }, { name: '02-demo.mp4', kind: 'video', url: '/preview/2' }] }))
    vi.stubGlobal('fetch', network)
    render(<CreatorSpaceFolderInspection sourceUrl="https://drive.google.com/drive/folders/FOLDER_ID_001" onReady={onReady} />)
    fireEvent.click(screen.getByRole('button', { name: 'Baca folder' }))
    expect(onReady).toHaveBeenCalledWith('')
    await waitFor(() => expect(screen.getByText('01-cover.jpg, 02-demo.mp4')).toBeTruthy())
    expect(onReady).toHaveBeenLastCalledWith('https://drive.google.com/drive/folders/FOLDER_ID_001')
    expect(screen.getByRole('button', { name: 'Baca ulang folder' })).toBeTruthy()
  })
  it('shows naming error without marking invalid folder ready', async () => {
    const onReady = vi.fn()
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: 'Nomor 02 tidak ditemukan.' }, { status: 422 })))
    render(<CreatorSpaceFolderInspection sourceUrl="folder" onReady={onReady} />)
    fireEvent.click(screen.getByRole('button', { name: 'Baca folder' }))
    await waitFor(() => expect(screen.getByText('Nomor 02 tidak ditemukan.')).toBeTruthy())
    expect(onReady).not.toHaveBeenCalledWith('folder')
  })
})
