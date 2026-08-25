'use client'

import { useCallback, useRef, useState } from 'react'

/**
 * Shared spring for strip reorder animations (Motion `layout` wrappers):
 * snappy enough to track rapid hover-swaps without feeling laggy. Both
 * thumbnail strips import this so their feel stays identical.
 */
export const STRIP_SPRING = { type: 'spring', stiffness: 450, damping: 40 } as const

/**
 * Pointer-based drag & drop for thumbnail strips (Register Produk queue and
 * the registered-product carousel strip share it).
 *
 * Deliberately NOT the native HTML5 drag API: browsers refuse to even start
 * that gesture in too many real contexts (draggable buttons swallow it,
 * Safari wants -webkit-user-drag, nested images hijack it, Radix dialogs get
 * flaky), and a synthetic test can't reproduce it — which is exactly how two
 * "QC passed" attempts still failed under a real hand. Pointer events put the
 * whole gesture under our control: press → move ≥5px → live-swap while
 * hovering another slot → release commits. Works identically for mouse and
 * touch (pair with `touch-none` on the draggable elements).
 *
 * The move/up tracking lives on WINDOW listeners, not on the pressed element:
 * with real input, pointermove lands on whichever slot is under the cursor
 * (setPointerCapture proved unreliable in practice), so the gesture must not
 * depend on which element the events target. A plain click never becomes a
 * drag (5px threshold), and the click that follows a completed drag is
 * suppressed via `consumeClick` so selection doesn't fire after a reorder.
 */
export function useStripDnD({
  ownCount,
  onStart,
  onSwap,
  onEnd,
}: {
  /** Slots [0, ownCount) are draggable; the rest ignore the gesture entirely. */
  ownCount: number
  /** Fired once when a gesture starts moving (threshold crossed). */
  onStart?: () => void
  /** Live-reorder while hovering: move item `from` to index `to`. */
  onSwap: (from: number, to: number) => void
  /** Fired on release after an actual drag (never after a plain click). */
  onEnd?: () => void
}) {
  const [dragging, setDragging] = useState<number | null>(null)
  // Per-gesture state lives in a ref: the window-level move handler must read
  // the LATEST index even though React state hasn't re-rendered yet between
  // rapid swaps.
  const gesture = useRef<{ index: number; startX: number; startY: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)

  // Hit-test: which [data-strip-slot] sits under the pointer right now?
  const slotIndexAt = useCallback((x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-strip-slot]')
    if (!el) return null
    const idx = Number(el.getAttribute('data-strip-index'))
    return Number.isInteger(idx) ? idx : null
  }, [])

  const thumbProps = useCallback(
    (index: number) => ({
      'data-strip-slot': true,
      'data-strip-index': index,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (index >= ownCount) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        gesture.current = { index, startX: e.clientX, startY: e.clientY, moved: false }

        // Window-level tracking: see docstring — the events may target any
        // element while dragging, so they are intercepted globally.
        const move = (ev: PointerEvent) => {
          const g = gesture.current
          if (!g) return
          if (!g.moved) {
            if (Math.hypot(ev.clientX - g.startX, ev.clientY - g.startY) < 5) return
            g.moved = true
            justDragged.current = true
            onStart?.()
            setDragging(g.index)
          }
          const over = slotIndexAt(ev.clientX, ev.clientY)
          if (over === null || over === g.index || over >= ownCount) return
          onSwap(g.index, over)
          g.index = over
          setDragging(over)
        }
        const up = () => {
          const g = gesture.current
          gesture.current = null
          setDragging(null)
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          if (!g?.moved) return
          // Clear justDragged on a macrotask so the click dispatched right
          // after this pointerup still sees it (and gets suppressed), while
          // the NEXT independent click starts clean.
          setTimeout(() => {
            justDragged.current = false
          }, 0)
          onEnd?.()
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      },
    }),
    [ownCount, onStart, onSwap, onEnd, slotIndexAt],
  )

  // Spread FIRST in the consumer's onClick: drops the phantom select that
  // follows a finished drag.
  const consumeClick = useCallback((e: { preventDefault(): void; stopPropagation(): void }) => {
    if (justDragged.current) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, [])

  return { dragging, thumbProps, consumeClick }
}
