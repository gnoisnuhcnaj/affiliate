// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { usePersistentColumnSizing } from '@/hooks/use-persistent-column-sizing'
afterEach(() => { cleanup(); localStorage.clear() })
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
