import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CreatorSpaceWorkspace } from '@/components/creator-space-workspace'

vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'test-theme' } }))

describe('Creator Space responsive workspace', () => {
  it('keeps the table full-width below the desktop three-panel breakpoint', () => {
    const html = renderToStaticMarkup(<CreatorSpaceWorkspace selected={null} mode="staff" table={<span>Table fixture</span>} />)
    expect(html).toContain('md:col-span-full xl:col-span-1')
    expect(html).toContain('Table fixture')
    expect(html).toContain('Pilih kiriman pada tabel')
    expect(html).toContain('min-h-0 min-w-0 ring-0 inset-ring-2 inset-ring-foreground/10 max-md:inset-ring-0')
  })
})
