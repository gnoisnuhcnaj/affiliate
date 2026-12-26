// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { ContentCardMedia, type ContentItem } from '@/components/content-grid'

afterEach(cleanup)

const card = (item: Partial<ContentItem>) =>
  render(
    <ContentCardMedia
      now={null}
      photo={{ id: 'c1', filename: '', jenis: 'single_photo', judul: null, products: [], picName: 'Jan', uploadedAt: '2026-12-26T00:00:00.000Z', ...item }}
    />,
  ).container

it('shows the video of a reel, which has no photo of its own', () => {
  const reel = card({ jenis: 'reel', videoFilename: 'contents/001-R/001-R_01_a.mp4' })
  expect(reel.querySelector('video')?.getAttribute('src')).toBe('/videos/contents/001-R/001-R_01_a.mp4')
  expect(reel.querySelector('img[alt="Foto produk"]')).toBeNull()
})

it('keeps the cover of a photo and of a carousel that starts with a video', () => {
  expect(card({ filename: 'a.jpg' }).querySelector('img')?.getAttribute('src')).toBe('/photos/a.jpg')
  cleanup()
  expect(card({ jenis: 'carousel', filename: 'b.mp4' }).querySelector('video')?.getAttribute('src')).toBe('/videos/b.mp4')
})
