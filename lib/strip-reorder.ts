'use client'

import { useCallback, useRef } from 'react'

/**
 * Shared spring for the Motion `Reorder` strips (Register Produk queue and
 * the registered-product carousel): snappy enough to track rapid hover
 * crossings without feeling laggy. Both strips import this so their feel
 * stays identical.
 */
export const STRIP_SPRING = { type: 'spring', stiffness: 450, damping: 40 } as const

/**
 * Click-vs-drag guard for Motion Reorder thumbs. The browser fires a click
 * whenever pointerdown/up land on the same element — even after a full drag
 * — so a finished reorder would otherwise also switch the selection to
 * whatever thumb is under the cursor at drop time.
 *
 * Pair with Reorder.Item's onDragStart/onDragEnd, and call consumeClick()
 * FIRST inside the thumb's onClick.
 */
export function useStripSelectGuard() {
  const justDragged = useRef(false)

  const markDragStart = useCallback(() => {
    justDragged.current = true
  }, [])
  // Clear on a macrotask so the click dispatched right after pointerup still
  // sees the flag (and gets suppressed), while the NEXT independent click
  // starts clean.
  const markDragEnd = useCallback(() => {
    setTimeout(() => {
      justDragged.current = false
    }, 0)
  }, [])
  const consumeClick = useCallback((e: { preventDefault(): void; stopPropagation(): void }) => {
    if (justDragged.current) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, [])

  return { markDragStart, markDragEnd, consumeClick }
}
