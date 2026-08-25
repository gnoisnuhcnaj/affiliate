'use client'

import type { CSSProperties } from 'react'
import { motion, type Transition } from 'motion/react'
import { cn } from '@/lib/utils'

const BLUR_PX = { none: 0, soft: 12, medium: 24, hard: 40 } as const

/**
 * Multicolor glow behind a control (faithful port of the 21st.dev
 * "glow-effect"): one FULL-SIZE layer per color sits behind the host, each
 * heavily blurred and shaped into a rounded capsule (borderRadius 50), all
 * breathing/rotating with staggered phases. In `colorShift` every layer also
 * cycles through the whole palette, so the hues chase each other around the
 * silhouette. The host paints on top; what the eye sees is the morphing
 * colored cloud peeking out past its edges.
 *
 * Do NOT simplify this back into a masked thin rim (BorderTrail-style carve):
 * a 3px band has too little colored mass — next to an inverted bright button
 * on the dark theme it reads as nothing, and without the capsule radius +
 * rotation a full-size fill reads as a static glowing RECTANGLE. The recipe
 * here (radius 50 + per-layer blur + constant motion) is what dodges both.
 *
 * Usage: wrap the target in a `relative` container, render this FIRST, then
 * the control with `relative` so it stacks above.
 *
 * Performance notes: five tiny blurred layers animating transform/background
 * only — one instance per page is negligible (WAAPI-driven paint); keep it
 * that way. Mount it where the CTA lives, not app-wide.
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
  /** colorShift: hues chase + breathe. rotate/pulse: geometric variants. */
  mode?: 'colorShift' | 'rotate' | 'pulse'
  /** Per-layer blur — preset name or explicit px. */
  blur?: keyof typeof BLUR_PX | number
  /** Base size of the colored cloud relative to the host (<1 hugs edges). */
  scale?: number
  /** Seconds per full cycle. */
  duration?: number
  /** Motion transition override (duration/delay win over props above). */
  transition?: Transition
}) {
  const baseTransition: Transition = { repeat: Infinity, duration, ease: 'linear' }
  const blurPx = typeof blur === 'number' ? blur : BLUR_PX[blur]

  const animateFor = (index: number) => {
    switch (mode) {
      case 'rotate':
        // Alternating spin directions make the capsules sweep past each other.
        return { rotate: [0, index % 2 === 0 ? 180 : -180], scale: [scale, scale * 0.85, scale] }
      case 'pulse':
        return { scale: [scale, scale + (index + 1) * 0.06, scale] }
      default:
        // Full rotation of the palette starting at THIS layer's color; ending
        // back on it makes every loop seamless. Negative delays offset each
        // layer's phase so the shift never rests.
        return {
          backgroundColor: [...colors.slice(index), ...colors.slice(0, index), colors[index]],
          scale: [scale, scale * 1.08, scale],
        }
    }
  }

  // Capsule rounding + the blur turn each rectangle into a soft blob — this
  // pairing is exactly what removes the hard-box read.
  const layerStyle: CSSProperties = { borderRadius: 50, filter: `blur(${blurPx}px)` }

  return (
    // pointer-events-none + aria-hidden: purely decorative, never interactive,
    // invisible to the a11y tree (the host control carries the semantics).
    <div aria-hidden className={cn('pointer-events-none absolute inset-0', className)} style={style}>
      {/* Faint neutral halo underneath — keeps a whisper of a rim where a
          color happens to sit between hues. */}
      <motion.div
        className="absolute inset-0"
        style={{ ...layerStyle, backgroundColor: 'rgb(128 128 128 / 12%)' }}
        animate={{ scale: [scale, scale * 0.97, scale] }}
        transition={baseTransition}
      />
      {colors.map((color, index) => (
        <motion.div
          key={`${color}-${index}`}
          className="absolute inset-0 will-change-transform"
          style={{ ...layerStyle, backgroundColor: color }}
          animate={animateFor(index)}
          transition={{ ...baseTransition, delay: -(index * duration) / colors.length }}
        />
      ))}
    </div>
  )
}
