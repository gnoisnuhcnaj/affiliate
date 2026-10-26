import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CreatorSpaceListFilters } from '@/components/creator-space-list-filters'

describe('Creator Space filter controls', () => {
  it('keeps Creator and Staff search touch-readable and uses the same controlled filter', () => {
    for (const mode of ['creator', 'staff'] as const) {
      const html = renderToStaticMarkup(<CreatorSpaceListFilters search="Brand" onSearchChange={() => {}} filter="paid" onFilterChange={() => {}} mode={mode} view="table" onViewChange={() => {}} />)
      expect(html).toContain('md:text-xs')
      expect(html).toContain('text-base')
      expect(html).toContain('value="Brand"')
      expect(html).toContain('Filter kiriman')
      expect(html).toContain('aria-label="Tampilan Tabel"')
      expect(html).toContain('aria-label="Tampilan Kanban"')
      expect(html.indexOf('Filter kiriman')).toBeLessThan(html.indexOf('Tampilan kiriman'))
    }
  })
})
