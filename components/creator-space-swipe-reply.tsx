'use client'

import { useRef, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'

export function CreatorSpaceSwipeReply({ children, onReply, disabled = false }: { children: ReactNode; onReply: () => void; disabled?: boolean }) {
  const reduceMotion = useReducedMotion()
  const dragged = useRef(false)
  if (disabled) return <>{children}</>
  return <motion.div
    className="min-w-0 touch-pan-y"
    drag={disabled ? false : 'x'}
    dragDirectionLock
    dragConstraints={{ left: 0, right: 64 }}
    dragElastic={0}
    dragSnapToOrigin
    onDragStart={() => { dragged.current = true }}
    onDragEnd={(_event, info) => {
      if (!disabled && info.offset.x >= 48 && Math.abs(info.offset.x) > Math.abs(info.offset.y)) onReply()
      requestAnimationFrame(() => { dragged.current = false })
    }}
    onClickCapture={event => { if (dragged.current) { event.preventDefault(); event.stopPropagation() } }}
    transition={reduceMotion ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.2 }}
  >{children}</motion.div>
}
