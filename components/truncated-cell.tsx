'use client'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Whether the element this ref points at is actually clipping its content.
 *
 * Shared by `TruncatedCell` and by the link cells, which wrap their own `<a>`
 * rather than use the component. Same measurement, same reasons — see the
 * component's doc comment.
 *
 * `ResizeObserver` on the element, NOT a window resize listener. Dragging a
 * column resizes the cells inside it while leaving the window — and those
 * cells do not re-render, since their props did not change — so nothing else
 * would ever re-measure. A window listener caught the browser resize and
 * missed the drag, which is the gesture this whole feature exists for: widen a
 * column and its tooltips stayed on cells whose text now fits. The observer
 * fires on exactly the box change that matters, drag or not.
 */
export function useIsClipped(value?: string | null): {
  ref: (node: HTMLElement | null) => void
  clipped: boolean
} {
  const nodeRef = useRef<HTMLElement | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)
  const [clipped, setClipped] = useState(false)

  const measure = useCallback(() => {
    const node = nodeRef.current
    // Layout is not settled on the first commit (fonts, the grid's own fill
    // pass), so a zero-sized box reads as "not clipped" and would never fire.
    if (!node || node.clientWidth === 0) return
    setClipped(node.scrollWidth > node.clientWidth + 1)
  }, [])

  // A callback ref rather than an object ref: the same element is about to be
  // handed to `TooltipTrigger asChild`, and Radix composes that ref with the
  // child's — a plain `useRef` assigned via `ref={ref}` survives that, but a
  // callback keeps the two from fighting over the same slot.
  const ref = useCallback(
    (node: HTMLElement | null) => {
      // A `Tooltip` appearing or disappearing around this element remounts it,
      // which calls this ref again with null and then with the node; without
      // the disconnect the old observer would keep watching a detached box.
      observerRef.current?.disconnect()
      nodeRef.current = node
      if (!node) return
      const observer = new ResizeObserver(measure)
      observer.observe(node)
      observerRef.current = observer
      measure()
    },
    [measure],
  )

  useEffect(() => {
    measure()
    return () => observerRef.current?.disconnect()
  }, [measure, value])

  return { ref, clipped }
}

/**
 * A table cell whose text is clipped, showing the full text on hover — but
 * ONLY when it is actually clipped.
 *
 * Column widths are the reader's choice (2026-10-02): every column is now
 * draggable, so a caption, a product name or a comment can end up narrower
 * than its text. Clipping is the correct trade — a wrapping cell changes the
 * row's height mid-drag, which is exactly the jump the resizing work removed —
 * but a clipped cell that cannot be read is not a trade worth making. So the
 * cell clips, and the full text comes back on hover.
 *
 * The condition matters as much as the affordance. A tooltip on a cell whose
 * text already fits tells the reader nothing — the text they hover to reveal is
 * the text they can already read — and a table where every cell pops a tooltip
 * trains people to ignore them, which is exactly when a genuinely clipped one
 * stops working. So the trigger is gated on `useIsClipped`, a live
 * measurement of whether this element's content is wider than the box showing
 * it.
 *
 * Deliberately NOT a native `title`: this renders inside a table with sticky
 * headers, and the browser's own tooltip is delayed, unstyled, and paints
 * underneath those headers. The shadcn Tooltip portals to the top layer.
 *
 * The trigger is the child itself (`asChild`), so there is no extra element
 * between the cell and its text — which would break the grid's own
 * `truncate` sizing on the `<td>`.
 */
export function TruncatedCell({
  children,
  className,
  value,
}: {
  /** The visible, clipped content. */
  children: ReactNode
  /** Full text for the tooltip. Omit to render no tooltip. */
  value?: string | null
  className?: string
}) {
  const { ref, clipped } = useIsClipped(value)

  if (!value) {
    return <span className={className}>{children}</span>
  }

  const content = (
    // `block` + `max-w-full`, not just `min-w-0`: the trigger is an inline
    // span, and an inline box ignores `min-width` and `max-width` entirely — it
    // took its full text width and overflowed the cell instead of clipping
    // inside it.
    <span ref={ref} className={cn('block min-w-0 max-w-full truncate', className)}>
      {children}
    </span>
  )

  if (!clipped) {
    return content
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{content}</TooltipTrigger>
      <TooltipContent className="max-w-sm">{value}</TooltipContent>
    </Tooltip>
  )
}