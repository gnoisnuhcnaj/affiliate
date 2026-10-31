// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { CreatorSpaceListFilters } from '@/components/creator-space-list-filters'
import type { CreatorSpaceViewFilter } from '@/lib/creator-space-view-filters'

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
  motion: {
    button: (props: ButtonHTMLAttributes<HTMLButtonElement> & { whileTap?: unknown; whileHover?: unknown; transition?: unknown }) => {
      const { whileTap, whileHover, transition, ...buttonProps } = props
      void whileTap
      void whileHover
      void transition
      return <button {...buttonProps} />
    },
    a: 'a',
    span: 'span',
  },
  useReducedMotion: () => true,
}))
vi.mock('@/lib/hooks/use-hover-capable', () => ({ useHoverCapable: () => false }))
vi.mock('@/components/motion/tabs', () => ({
  Tabs: ({ children }: { children: ReactNode }) => <>{children}</>,
  TabsList: ({ children, role, 'aria-label': label }: { children: ReactNode; role?: string; 'aria-label'?: string }) => <div role={role} aria-label={label}>{children}</div>,
}))

describe('Creator Space filter controls', () => {
  it('keeps Creator and Staff search compact beside the view toggle and renders controlled multi-select filters', () => {
    for (const mode of ['creator', 'staff'] as const) {
      const html = render(
        <CreatorSpaceListFilters
          search="Brand"
          onSearchChange={() => {}}
          filters={['need_review', 'rejected']}
          onFiltersChange={() => {}}
          mode={mode}
          view="table"
          onViewChange={() => {}}
        />,
      )
      expect(html.container.querySelector('input')?.getAttribute('placeholder')).toBe('Cari')
      expect(html.container.querySelector('[data-slot="input-group"]')?.className).toContain('shrink-0')
      expect(html.container.querySelector('[aria-label="Tampilan kiriman"]')?.parentElement?.className).toContain('items-center')
      expect(screen.getByRole('group', { name: 'Filter kiriman' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Review' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: 'Revise' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.queryByRole('button', { name: 'Semua status' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Add to Library' }) !== null).toBe(mode === 'staff')
      expect(screen.getByRole('button', { name: 'Ready To Pay' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'PAID' })).toBeTruthy()
      expect(html.container.querySelector('[data-slot="input-group"]')?.className).toContain('w-[clamp(5rem,20%,13rem)]')
      expect(screen.getByRole('radio', { name: 'Tampilan Tabel' })).toBeTruthy()
      expect(screen.getByRole('radio', { name: 'Tampilan Kanban' })).toBeTruthy()
      expect(screen.queryByRole('combobox')).toBeNull()
      html.unmount()
    }
  })

  it('allows deselecting active filters without an All control', () => {
    const onFiltersChange = vi.fn<(filters: CreatorSpaceViewFilter[]) => void>()
    render(
      <CreatorSpaceListFilters
        search=""
        onSearchChange={() => {}}
        filters={['need_review', 'rejected']}
        onFiltersChange={onFiltersChange}
        mode="staff"
      />,
    )
    const filters = screen.getByRole('group', { name: 'Filter kiriman' })
    fireEvent.click(within(filters).getByRole('button', { name: 'Review' }))
    expect(onFiltersChange).toHaveBeenLastCalledWith(['rejected'])
  })
})
