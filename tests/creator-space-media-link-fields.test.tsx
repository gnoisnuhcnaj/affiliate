// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CreatorSpaceMediaLinkFields } from '@/components/creator-space-media-link-fields'
import { parseCreatorSpaceMediaLinks, type CreatorSpaceMediaFormat } from '@/lib/creator-space-media-links'
afterEach(cleanup)
function Form() {
  const [format, setFormat] = useState<CreatorSpaceMediaFormat>('single_photo')
  const [links, setLinks] = useState([''])
  return <CreatorSpaceMediaLinkFields format={format} links={links} attempted onFormatChange={value => { setFormat(value); setLinks(value === 'carousel' ? ['', ''] : ['']) }} onLinksChange={setLinks} />
}
describe('BEUI pill media format fields', () => {
  it('shows one photo/video field and at least two ordered carousel fields', () => {
    render(<Form />)
    expect(screen.getByRole('tab', { name: 'Single Photo' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(screen.getByText('Akses setiap link harus “Anyone with the link”')).toBeTruthy()
    expect(screen.queryByText('Carousel bisa mix foto/video; maksimal 20 slide')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Reel' }))
    expect(screen.getByRole('textbox', { name: 'Link Video Google Drive' })).toBeTruthy()
    expect(screen.queryByText('Carousel bisa mix foto/video; maksimal 20 slide')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Carousel' }))
    expect(screen.getByRole('textbox', { name: 'Slide 1 · Cover' })).toBeTruthy()
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    expect(screen.getByText('Carousel bisa mix foto/video; maksimal 20 slide')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah Slide' }))
    expect(screen.getByRole('textbox', { name: 'Slide 3' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Slide 2' }))
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Hapus Slide 1' })).toBeNull()
  })
  it('puts the green success indicator inside the field and uses a compact error without retry', () => {
    const props = { format: 'single_photo' as const, links: ['https://drive.google.com/file/d/FILE_ONE001/view'], attempted: false, onFormatChange: () => {}, onLinksChange: () => {} }
    const { rerender } = render(<CreatorSpaceMediaLinkFields {...props} validation={[{ status: 'valid' }]} />)
    const status = screen.getByRole('status', { name: 'Link berhasil diperiksa' })
    expect(status.closest('[data-slot="input-group-addon"]')?.getAttribute('data-align')).toBe('inline-end')
    expect(status.querySelector('svg')?.classList.contains('text-success')).toBe(true)
    rerender(<CreatorSpaceMediaLinkFields {...props} validation={[{ status: 'error', error: 'File Drive belum dapat diverifikasi. Periksa link dan akses publik, lalu coba lagi.' }]} />)
    expect(screen.getByText('Periksa link dan akses publik.').classList.contains('truncate')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Periksa ulang' })).toBeNull()
  })
  it('labels only changed revision fields', () => {
    render(<CreatorSpaceMediaLinkFields format="carousel" links={['', '']} attempted={false} changedSlides={[false, true]} onFormatChange={() => {}} onLinksChange={() => {}} />)
    expect(screen.getAllByText('Hasil revisi')).toHaveLength(1)
    expect(screen.getByText('Hasil revisi').closest('[data-slot="field"]')?.querySelector('input')?.id).toBe('submission-carousel-link-1')
  })
  it('rejects duplicate canonical file IDs, folders and wrong counts without API key', () => {
    const one = 'https://drive.google.com/file/d/FILE_ONE001/view'
    const two = 'https://drive.google.com/file/d/FILE_TWO002/view'
    expect(parseCreatorSpaceMediaLinks('carousel', [two, one]).links).toEqual([two, one])
    expect(() => parseCreatorSpaceMediaLinks('carousel', [one, `${one}?usp=sharing`])).toThrow(/dua kali/)
    expect(() => parseCreatorSpaceMediaLinks('carousel', [one])).toThrow(/2–20/)
    expect(() => parseCreatorSpaceMediaLinks('reel', [one, two])).toThrow(/tepat satu/)
    expect(() => parseCreatorSpaceMediaLinks('single_photo', ['https://drive.google.com/drive/folders/FOLDER_ID_001'])).toThrow(/bukan folder/)
  })
})
