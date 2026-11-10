'use client'

import { motion, useReducedMotion } from 'motion/react'
import { EASE_OUT } from '@/lib/ease'
import { cn } from '@/lib/utils'
import type { LinkValidation } from '@/hooks/use-creator-link-validation'

/** Adapted from BEUI todo-list TodoStatusIcon: rotating arc → drawn check/cross. */
export function CreatorLinkStatusIcon({ status }: { status: LinkValidation['status'] }) {
  const reduce = useReducedMotion()
  if (status === 'idle') return null
  const label = status === 'checking' ? 'Memeriksa link…' : status === 'valid' ? 'Link berhasil diperiksa' : 'Link bermasalah'
  if (status === 'checking') return <span role="status" aria-label={label} className="inline-flex shrink-0 items-center"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.2" /><path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></span>
  return <span role="status" aria-label={label} className="inline-flex shrink-0 items-center">
    <motion.svg aria-hidden="true" viewBox="0 0 24 24" initial={false} className={cn('size-5 overflow-visible text-muted-foreground', status === 'valid' && 'text-success', status === 'error' && 'text-destructive')}>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.2" />
      <motion.path d="M7.5 12.25 10.5 15.25 16.75 8.75" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={false} animate={{ pathLength: status === 'valid' ? 1 : 0, opacity: status === 'valid' ? 1 : 0 }} transition={{ duration: reduce ? 0 : 0.24, ease: EASE_OUT }} />
      <motion.path d="M12 7.5V12.5M12 16V16.1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" initial={false} animate={{ pathLength: status === 'error' ? 1 : 0, opacity: status === 'error' ? 1 : 0 }} transition={{ duration: reduce ? 0 : 0.2, ease: EASE_OUT }} />
    </motion.svg>
  </span>
}
