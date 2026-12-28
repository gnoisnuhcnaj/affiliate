// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PageFilters } from '@/components/page-filters'

afterEach(cleanup)

it('puts every filter of a phone behind one button that says how many are on', async () => {
  const onReset = vi.fn()
  const filters = (active: boolean) => [
    { label: 'Platform', active, control: <button type="button">Semua platform</button> },
    { label: 'Urutan', active: false, control: <button type="button">Terbaru dulu</button> },
  ]
  const { rerender } = render(<PageFilters filters={filters(false)} onReset={onReset} resultLabel="4 unggahan" />)
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  const panel = within(await screen.findByRole('dialog'))
  expect(panel.getByText('Platform')).toBeTruthy()
  expect(panel.getByRole('button', { name: 'Terbaru dulu' })).toBeTruthy()
  expect(panel.queryByRole('button', { name: 'Reset' })).toBeNull()

  rerender(<PageFilters filters={filters(true)} onReset={onReset} resultLabel="1 unggahan" />)
  expect(document.querySelector('[aria-label="Filter, 1 aktif"]')).toBeTruthy()
  fireEvent.click(panel.getByRole('button', { name: 'Reset' }))
  expect(onReset).toHaveBeenCalledOnce()
  expect(panel.getByRole('button', { name: 'Lihat 1 unggahan' })).toBeTruthy()
})
