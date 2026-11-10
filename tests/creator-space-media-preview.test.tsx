// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CreatorSpaceMediaPreview } from '@/components/creator-space-media-preview'
const carousel = vi.hoisted(() => ({ selected: 0, events: new Map<string, () => void>(), prev: vi.fn(), next: vi.fn() }))
vi.mock('next/image', () => ({ default: ({ src, alt, onLoad, onError }: { src: string; alt: string; onLoad: () => void; onError: () => void }) => <img src={src} alt={alt} onLoad={onLoad} onError={onError} /> }))
vi.mock('@/components/ui/carousel', async () => {
  const { useEffect } = await import('react')
  const api = { selectedScrollSnap: () => carousel.selected, on: (event: string, listener: () => void) => carousel.events.set(event, listener), off: (event: string) => carousel.events.delete(event), scrollPrev: carousel.prev, scrollNext: carousel.next }
  return {
    Carousel: ({ children, setApi }: { children: ReactNode; setApi: (value: typeof api) => void }) => { useEffect(() => setApi(api), [setApi]); return <section>{children}</section> },
    CarouselContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    CarouselItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  }
})
afterEach(() => { cleanup(); carousel.selected = 0; carousel.events.clear(); vi.clearAllMocks() })
const media = [
  { name: '01-cover.jpg', kind: 'photo' as const, url: '/private/1' },
  { name: '02-demo.mp4', kind: 'video' as const, url: '/private/2' },
]
describe('mixed snapshot carousel preview', () => {
  it('renders first photo and navigation without mounting inactive video', () => {
    const { container } = render(<CreatorSpaceMediaPreview media={media} title="Carousel" />)
    expect(screen.getByAltText('01-cover.jpg').getAttribute('src')).toBe('/private/1')
    expect(container.querySelector('video')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('1 / 2')
    fireEvent.click(screen.getByRole('button', { name: 'Media berikutnya' }))
    expect(carousel.next).toHaveBeenCalledOnce()
    expect(screen.getByText('Cover')).toBeTruthy()
    act(() => { carousel.selected = 1; carousel.events.get('select')?.() })
    expect(screen.getByText('Slide 2')).toBeTruthy()
    expect(screen.queryByText('Cover')).toBeNull()
  })
  it('shows video controls without autoplay and supports inline retry', () => {
    const { container } = render(<CreatorSpaceMediaPreview media={[media[1]]} title="Video" />)
    const video = container.querySelector('video')!
    expect(screen.queryByText('Cover')).toBeNull()
    expect(video.controls).toBe(true)
    expect(video.autoplay).toBe(false)
    expect(video.getAttribute('preload')).toBe('metadata')
    fireEvent.error(video)
    expect(screen.getByText('Media tidak dapat dimuat.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(container.querySelector('video')).not.toBeNull()
  })
})
