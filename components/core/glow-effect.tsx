'use client'

import type { CSSProperties } from 'react'
import { motion, type Transition } from 'motion/react'
import { cn } from '@/lib/utils'

const BLUR_PX = { soft: 9, medium: 14, hard: 24 } as const

/**
 * A thin multicolor halo that hugs a control's outline (the "glow effect"
 * pattern from 21st.dev, reworked): one blurred layer per color sits behind
 * the host, each cycling through the palette with a staggered phase so the
 * hues chase each other around the shape (`mode="colorShift"`).
 *
 * The halo FOLLOWS THE BORDER, not the filled box: the container carries the
 * BorderTrail mask pair (padding-box ∩ border-box over a transparent
 * `border-[3px]`), which carves everything away except a 3px band riding the
 * element's rounded edge (lifted 1px clear of the host so the opaque control
 * doesn't swallow half of it); a single small blur on that band turns it into
 * a soft rim light. Filling the whole box instead reads as a thick glowing
 * rectangle — never go back to unmasked full-size layers.
 *
 * Usage: wrap the target in a `relative` container, render this FIRST
 (decorative backdrop), then the real control with `relative` so it paints
 * above. Pass a rounding class matching the control (`className="rounded-lg"`
 * for shadcn Button) so the rim traces its exact silhouette, corners included.
 *
 * Performance notes (why this stays cheap):
 * - Animates only background-color (WAAPI) on TINY masked layers plus ONE
 *   static blur filter on the container — one instance per page is negligible;
 *   keep it that way (don't scatter these across grids).
 * - The loop runs continuously once mounted — fine for CTA buttons, but mount
 *   it where the CTA lives, not app-wide.
 */
export function GlowEffect({
  className,
  style,
  colors = ['#FF5733', '#33FF57', '#3357FF', '#F1C40F'],
  mode = 'colorShift',
  blur = 'soft',
  transition,
  duration = 5,
}: {
  className?: string
  style?: CSSProperties
  /** Palette the layers cycle through. */
  colors?: string[]
  /** colorShift: hues chase each other. pulse: layers hold their own color. */
  mode?: 'colorShift' | 'pulse'
  /** Rim blur — preset name or explicit px. Small values hug the outline. */
  blur?: keyof typeof BLUR_PX | number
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
    // Same carve as BorderTrail: border-[3px] sets the RIM THICKNESS, the mask
    // pair deletes everything outside that transparent border band, and the
    // one blur filter melts the band into a halo around the outline.
    // -inset-px lifts the band 1px clear of the host edge — otherwise the
    // opaque button swallows the inward half of the halo and it reads faint.
    <div
      aria-hidden
      className="pointer-events-none absolute -inset-px rounded-[inherit] border-[3px] border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
      style={{ filter: `blur(${blurPx}px)`, ...style }}
    >
      {colors.map((color, index) => (
        <motion.div
          key={`${color}-${index}`}
          className="absolute inset-0"
          style={{ backgroundColor: color }}
          animate={
            mode === 'colorShift'
              ? // Full rotation of the palette starting at THIS layer's color;
                // ending back on it makes every loop seamless. Negative delays
                // offset each layer's phase so the shift never rests.
                { backgroundColor: [...colors.slice(index), ...colors.slice(0, index), color] }
              : undefined
          }
          transition={{ ...baseTransition, delay: -(index * duration) / colors.length }}
        />
      ))}
    </div>
  )
}
