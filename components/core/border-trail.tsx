'use client'

import type { CSSProperties } from 'react'
import { motion, type Transition } from 'motion/react'
import { cn } from '@/lib/utils'

/**
 * A comet of light that travels endlessly along a card's border (the
 * "border beam" pattern from 21st.dev, ported to this repo's conventions).
 * The masked wrapper carves a 1px channel out of its own transparent border;
 * the square gradient rides `offset-path: rect(...)` around that channel.
 *
 * Performance notes (why this stays cheap):
 * - Render it on AT MOST one element per view (here: the selected thumb).
 * - It animates a single small layer's offset-distance — no layout work,
 *   just paint/composite of a few dozen pixels.
 * - Do NOT hang huge blurred box-shadows on the moving square: they force a
 *   full repaint every frame. Scale any glow to the element (see callers).
 */
export function BorderTrail({
  className,
  size = 60,
  transition,
  delay,
  style,
}: {
  /** Gradient classes for the comet head (Tailwind from-/via-/to-*). */
  className?: string
  /** Square side of the comet in px — also rounds the offset-path corners. */
  size?: number
  /**
   * Motion transition override; defaults to a 5s linear loop.
   *
   * The default stays a LOOP. Making it a single run was tried and reverted:
   * with `repeat` absent from the base, Motion mounted the element but never
   * started an animation at all (`getAnimations()` returned 0, `offsetDistance`
   * pinned at `100%`), so the beacon did not move. `repeat: 0` — the way to ask
   * for "exactly once" — fails the same way: Motion reads a zero repeat as "no
   * iterations to run" and skips the animation. Found by browser QC.
   *
   * So a permanent comet is what the component offers. The Workspace row uses
   * it to point at a selection; a caller that wants a shorter period passes a
   * `duration`.
   */
  transition?: Transition
  delay?: number
  style?: CSSProperties
}) {
  const baseTransition: Transition = { repeat: Infinity, duration: 5, ease: 'linear' }

  return (
    // pointer-events-none: purely decorative; aria-hidden keeps it out of the
    // a11y tree (the host thumb already carries role/aria semantics).
    // border-2 sets the visible trail's THICKNESS: the mask pair carves away
    // everything except this transparent border band.
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border-2 border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
    >
      <motion.div
        className={cn('absolute aspect-square bg-gradient-to-l from-blue-500 via-cyan-400 to-transparent', className)}
        style={{
          width: size,
          offsetPath: `rect(0 auto auto 0 round ${size}px)`,
          ...style,
        }}
        initial={{ offsetDistance: '0%' }}
        animate={{ offsetDistance: '100%' }}
        transition={{ ...baseTransition, ...transition, delay: transition?.delay ?? delay }}
      />
    </div>
  )
}
