'use client'

import type { CSSProperties } from 'react'
import { motion, type Transition } from 'motion/react'
import { cn } from '@/lib/utils'

const BLUR_PX = { soft: 10, medium: 20, hard: 40 } as const

/**
 * A soft multicolor aura that breathes behind a call-to-action (the "glow
 * effect" pattern from 21st.dev, ported to this repo's conventions). One
 * blurred layer per color sits absolutely behind the host element; each layer
 * cycles through the palette with a staggered phase, so the hues appear to
 * chase each other around the shape (`mode="colorShift"`).
 *
 * Usage: wrap the target in a `relative` container, render this FIRST
 * (decorative backdrop), then the real control with `relative` so it paints
 * above. Pass a rounding class matching the control (`className="rounded-lg"`
 * for shadcn Button) so the halo hugs its corners.
 *
 * Performance notes (why this stays cheap):
 * - Animates only paint/composite properties (background-color, transform,
 *   static blur) on TINY layers — one instance per page is negligible even
 *   on modest hardware; keep it that way (don't scatter these across grids).
 * - The loop runs continuously once mounted — fine for two CTA buttons, but
 *   prefer mounting it where the CTA actually lives, not app-wide.
 */
export function GlowEffect({
  className,
  style,
  colors = ['#FF5733', '#33FF57', '#3357FF', '#F1C40F'],
  mode = 'colorShift',
  blur = 'medium',
  transition,
  scale = 1,
  duration = 5,
}: {
  className?: string
  style?: CSSProperties
  /** Palette the layers cycle through. */
  colors?: string[]
  /** colorShift: hues chase each other. pulse: layers hold their own color. */
  mode?: 'colorShift' | 'pulse'
  /** Layer blur — preset name or explicit px. */
  blur?: keyof typeof BLUR_PX | number
  /** Base size of the colored core relative to the host (0.9 hugs edges). */
  scale?: number
  /** Seconds per full cycle. */
  duration?: number
  /** Motion transition override (duration/delay win over props above). */
  transition?: Transition
}) {
  const baseTransition: Transition = { repeat: Infinity, duration, ease: 'linear', ...transition }
  const blurPx = typeof blur === 'number' ? blur : BLUR_PX[blur]

  return (
    // pointer-events-none + aria-hidden: purely decorative, never interactive,
    // invisible to the a11y tree (the host control carries the semantics).
    <div aria-hidden className={cn('pointer-events-none absolute inset-0', className)} style={style}>
      {colors.map((color, index) => (
        <motion.div
          key={`${color}-${index}`}
          className="absolute inset-0 rounded-[inherit]"
          style={{ backgroundColor: color, filter: `blur(${blurPx}px)` }}
          animate={
            mode === 'colorShift'
              ? // Full rotation of the palette starting at THIS layer's color;
                // ending back on it makes every loop seamless. Negative delays
                // offset each layer's phase so the shift never rests.
                { backgroundColor: [...colors.slice(index), ...colors.slice(0, index), color], scale: [scale, 1, scale] }
              : { scale: [scale, 1, scale] }
          }
          transition={{ ...baseTransition, delay: -(index * duration) / colors.length }}
        />
      ))}
    </div>
  )
}
