// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { act, cleanup, renderHook } from '@testing-library/react'
import { usePersistentColumnSizing } from '@/hooks/use-persistent-column-sizing'
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })
it('hydrates default server widths before restoring saved client widths without mismatch', async () => {
  localStorage.setItem('affiliate:creator-space:sizing:staff:one', JSON.stringify({ status: 145, code: 157 }))
  function Fixture() {
    const { columnSizing } = usePersistentColumnSizing('creator-space', 'staff:one')
    return <div data-width={columnSizing.status ?? 150}>{columnSizing.code ?? 160}</div>
  }
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Fixture />)
  expect(container.innerHTML).toContain('data-width="150"')
  document.body.append(container)
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  let root: ReturnType<typeof hydrateRoot> | undefined
  try {
    await act(async () => { root = hydrateRoot(container, <Fixture />) })
    expect(container.querySelector('div')?.getAttribute('data-width')).toBe('145')
    expect(container.textContent).toBe('157')
    expect(error.mock.calls.flat().join(' ')).not.toMatch(/hydration|hydrated|didn't match/i)
    expect(JSON.parse(localStorage.getItem('affiliate:creator-space:sizing:staff:one')!)).toEqual({ status: 145, code: 157 })
  } finally { await act(async () => root?.unmount()); container.remove() }
})
it('restores resized columns after remount and isolates Creator and Staff preferences', () => {
  const first = renderHook(() => usePersistentColumnSizing('creator-space', 'creator:one'))
  act(() => first.result.current.onColumnSizingChange({ status: 210, followers: 280 }))
  first.unmount()
  const reloaded = renderHook(() => usePersistentColumnSizing('creator-space', 'creator:one'))
  expect(reloaded.result.current.columnSizing).toEqual({ status: 210, followers: 280 })
  const staff = renderHook(() => usePersistentColumnSizing('creator-space', 'staff:one'))
  expect(staff.result.current.columnSizing).toEqual({})
})
it('keeps resizing functional if browser preferences are invalid', () => {
  localStorage.setItem('affiliate:creator-space:sizing:creator:one', 'invalid')
  const hook = renderHook(() => usePersistentColumnSizing('creator-space', 'creator:one'))
  expect(hook.result.current.columnSizing).toEqual({})
  act(() => hook.result.current.onColumnSizingChange(previous => ({ ...previous, status: 190 })))
  expect(hook.result.current.columnSizing.status).toBe(190)
})
