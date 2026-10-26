// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { CreatorSpaceSwipeReply } from '@/components/creator-space-swipe-reply'
const state = vi.hoisted(() => ({ end: undefined as undefined | ((event: unknown, info: { offset: { x: number; y: number } }) => void) }))
vi.mock('motion/react', () => ({ useReducedMotion: () => false, motion: { div: ({ children, onDragEnd }: { children: React.ReactNode; onDragEnd: typeof state.end }) => { state.end = onDragEnd; return <div>{children}</div> } } }))
afterEach(() => { cleanup(); state.end = undefined; vi.unstubAllGlobals() })
it('replies once only after a deliberate right swipe, not vertical or left gestures', () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 0 })
  const reply = vi.fn()
  render(<CreatorSpaceSwipeReply onReply={reply}><span>Message</span></CreatorSpaceSwipeReply>)
  state.end?.(null, { offset: { x: 20, y: 0 } })
  state.end?.(null, { offset: { x: -60, y: 0 } })
  state.end?.(null, { offset: { x: 55, y: 90 } })
  expect(reply).not.toHaveBeenCalled()
  state.end?.(null, { offset: { x: 55, y: 10 } })
  expect(reply).toHaveBeenCalledTimes(1)
})
it('does not wrap desktop or disabled messages in a gesture surface', () => {
  render(<CreatorSpaceSwipeReply disabled onReply={vi.fn()}><span>Message</span></CreatorSpaceSwipeReply>)
  expect(state.end).toBeUndefined()
})
