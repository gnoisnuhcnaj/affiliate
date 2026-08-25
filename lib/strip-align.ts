/**
 * Shared scroll alignment for thumbnail strips (Register Produk queue +
 * registered-product carousel variant strip). One behavior everywhere:
 *
 * - Slot 0 (the Cover / main photo) START-ALIGNS to the strip's leading
 *   edge — it is the anchor of the composition.
 * - Slides 2..N land DEAD-CENTER (embla-style). Pair this with a
 *   bottom-only half-window padding on the strip's track so the LAST slide
 *   can reach exact center (see the strips' spacer classes).
 * - SMOOTH scrolling via a direct container.scrollTo — NOT scrollIntoView,
 *   whose nested-container animations raced and reversed each other here.
 * - Positions come from getBoundingClientRect (+ scroll offset), immune to
 *   offsetParent chains (the strips hang off absolute/translated parents).
 */
export function alignStripThumb(container: HTMLElement, index: number): void {
  const el = container.querySelectorAll<HTMLElement>('[role="button"], button')[index]
  if (!el) return
  const cRect = container.getBoundingClientRect()
  const eRect = el.getBoundingClientRect()
  const top = eRect.top - cRect.top + container.scrollTop
  const left = eRect.left - cRect.left + container.scrollLeft
  const resolve = (offset: number, size: number, client: number, total: number) =>
    index === 0
      ? Math.max(0, Math.min(offset, total - client)) // start-align slot 0
      : Math.max(0, Math.min(offset + size / 2 - client / 2, total - client)) // center the rest
  container.scrollTo({
    top: resolve(top, eRect.height, container.clientHeight, container.scrollHeight),
    left: resolve(left, eRect.width, container.clientWidth, container.scrollWidth),
    behavior: 'smooth',
  })
}
