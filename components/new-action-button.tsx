'use client'

import type { ComponentProps } from 'react'
import { useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { BorderTrail } from '@/components/core/border-trail'
import { cn } from '@/lib/utils'

export function NewActionButton({ children, className, disabled, ...props }: ComponentProps<typeof Button>) {
  const reduceMotion = useReducedMotion()
  return <Button {...props} disabled={disabled} variant="outline" className={cn('relative overflow-hidden', className)}>
    {children}
    {!disabled && (reduceMotion ? <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-blue-500" /> : <BorderTrail size={36} className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700" />)}
  </Button>
}
