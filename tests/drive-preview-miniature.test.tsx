// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DrivePreview } from '@/components/drive-preview'
afterEach(cleanup)
it('scales the full player viewport without replacing the iframe when minimized', () => {
  const props = { src: 'about:blank', sourceUrl: 'https://drive.google.com/file/d/DEMO_MEDIA/view', title: 'Media preview' }
  const { rerender } = render(<DrivePreview {...props} />)
  const frame = screen.getByTitle('Media preview') as HTMLIFrameElement
  expect(frame.getAttribute('sandbox')).toBeNull()
  expect(frame.getAttribute('allow')).toContain('autoplay')
  expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin')
  rerender(<DrivePreview {...props} miniature />)
  expect(screen.getByTitle('Media preview')).toBe(frame)
  expect(frame.style.width).toBe('384px')
  expect(frame.style.height).toBe('672px')
  expect(frame.style.transform).toContain('scale(0.3333333333)')
  expect(screen.queryByText('Buka di Google Drive')).toBeNull()
  expect(screen.queryByText(/Memuat preview/)).toBeNull()
  rerender(<DrivePreview {...props} />)
  expect(screen.getByTitle('Media preview')).toBe(frame)
  expect(frame.style.transform).toBe('')
  expect(screen.queryByText('Buka di Google Drive')).toBeNull()
})
