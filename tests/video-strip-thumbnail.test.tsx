// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { VideoStripThumbnail } from '@/components/video-strip-thumbnail'

afterEach(cleanup)

describe('video strip thumbnail', () => {
  it('uses the preview frame instead of choosing a different thumbnail time', () => {
    const { container } = render(<VideoStripThumbnail src="blob:video" previewTime={2.5} />)
    const video = container.querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 8 })
    fireEvent.loadedData(video)
    expect(video.preload).toBe('auto')
    expect(video.currentTime).toBe(2.5)
    expect(video.autoplay).toBe(false)
    expect(video.className).toContain('pointer-events-none')
    expect(video.className).toContain('object-contain')
  })
  it('mirrors the initial preview at zero without an arbitrary seek', () => {
    const { container } = render(<VideoStripThumbnail src="blob:short" />)
    const video = container.querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 0.08 })
    fireEvent.loadedData(video)
    expect(video.currentTime).toBe(0)
  })
  it('follows a new paused preview position after media is ready', () => {
    const { container, rerender } = render(<VideoStripThumbnail src="blob:video" previewTime={1} />)
    const video = container.querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 8 })
    Object.defineProperty(video, 'readyState', { configurable: true, value: 2 })
    fireEvent.loadedData(video)
    rerender(<VideoStripThumbnail src="blob:video" previewTime={4} />)
    expect(video.currentTime).toBe(4)
  })
})
