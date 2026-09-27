'use client'

import { MotionConfig } from 'motion/react'
import type { Transition } from 'motion/react'

/**
 * App-level motion defaults.
 *
 * Without this, every `motion.*` outside the morph dialog falls back to Motion's
 * built-in `cubic-bezier(.25,.1,.35,1)` @300ms, which covers only 8.7% of its
 * distance in the first 10% of its time — every entrance reads as sluggish. The
 * curves below are the app's shared tokens; components that need a different
 * feel (the morph springs, the border comet's linear loop) still pass their own
 * `transition` and override this entirely.
 */

/** Entrance/exit: starts fast, feels responsive. */
export const EASE_OUT: Transition['ease'] = [0.23, 1, 0.32, 1]

/** On-screen movement that starts and ends at rest. */
export const EASE_IN_OUT: Transition['ease'] = [0.77, 0, 0.175, 1]

/** iOS-like curve for drawers and sheets. */
export const EASE_DRAWER: Transition['ease'] = [0.32, 0.72, 0, 1]

const DEFAULT_TRANSITION: Transition = {
  duration: 0.3,
  ease: EASE_OUT,
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={DEFAULT_TRANSITION}>
      {children}
    </MotionConfig>
  )
}
