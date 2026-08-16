'use client'

import { useRef } from 'react'
import { motion, useInView } from 'motion/react'

/** Options accepted by motion/react's useInView — derived so margin's template-literal type stays intact. */
type UseInViewOptions = NonNullable<Parameters<typeof useInView>[1]>

export interface InViewProps extends React.ComponentProps<typeof motion.div> {
  /** IntersectionObserver options forwarded to motion/react's useInView. */
  viewOptions?: UseInViewOptions
}

/**
 * Reveals its children with a variant animation when scrolled into view.
 * Pass `variants` (hidden/visible) on this element; descendant motion
 * components inherit the animation — e.g. with staggerChildren on the
 * visible transition for a staggered grid or table reveal.
 */
export function InView({ viewOptions, children, ...props }: InViewProps) {
  const ref = useRef<HTMLDivElement>(null)
  const isInView = useInView(ref, {
    once: true,
    amount: 0.1,
    ...viewOptions,
  })

  return (
    <motion.div ref={ref} animate={isInView ? 'visible' : 'hidden'} {...props}>
      {children}
    </motion.div>
  )
}
