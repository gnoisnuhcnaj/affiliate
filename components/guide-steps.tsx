'use client'

import type { ReactNode } from 'react'
import { CheckIcon, TriangleAlertIcon } from 'lucide-react'
import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
} from '@/components/reui/stepper'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

export interface GuideStep {
  id: string
  title: string
  /** Shown next to the title, e.g. the name of the phone that was found. */
  detail?: string
  status: 'done' | 'current' | 'waiting'
  problem?: boolean
  body?: ReactNode
}

/** The number only tells the stepper which row is the active one, so finished rows keep their state. */
const ACTIVE_ROW = 1

/** Vertical steps of a guide that ticks itself off. Only the current step is open. */
export function GuideSteps({ steps }: { steps: readonly GuideStep[] }) {
  return (
    <Stepper
      role="list"
      aria-orientation={undefined}
      orientation="vertical"
      value={ACTIVE_ROW}
      indicators={{
        completed: <CheckIcon className="size-3.5" aria-label="Selesai" />,
        failed: <TriangleAlertIcon className="size-3.5" aria-label="Perlu dibereskan" />,
      }}
    >
      <StepperNav className="w-full">
        {steps.map((step, index) => {
          const current = step.status === 'current'
          const last = index === steps.length - 1
          return (
            <StepperItem
              key={step.id}
              role="listitem"
              aria-current={current ? 'step' : undefined}
              step={current ? ACTIVE_ROW : ACTIVE_ROW + 1 + index}
              completed={step.status === 'done'}
              failed={step.problem === true}
              className="relative items-start"
            >
              <div className={cn('flex w-full items-start gap-3', !last && 'pb-6')}>
                <StepperIndicator className="data-[state=completed]:bg-success data-[state=completed]:text-white data-[state=inactive]:border data-[state=inactive]:border-border">
                  {index + 1}
                </StepperIndicator>
                <div className="mt-1 flex min-w-0 flex-1 flex-col gap-3">
                  <StepperTitle className={cn(step.status === 'waiting' && 'text-muted-foreground')}>
                    {step.title}
                    {step.detail && <span className="ml-2 font-normal text-muted-foreground">{step.detail}</span>}
                  </StepperTitle>
                  {step.body}
                </div>
              </div>
              {!last && (
                <StepperSeparator className="bg-border group-data-[state=completed]/step:bg-success absolute top-7 left-3 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
              )}
            </StepperItem>
          )
        })}
      </StepperNav>
    </Stepper>
  )
}

export function Hint({ children, problem = false }: { children: ReactNode; problem?: boolean }) {
  return (
    <p className={cn('text-sm leading-5', problem ? 'text-destructive' : 'text-muted-foreground')}>{children}</p>
  )
}

export function Waiting({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm leading-5" role="status">
      <Spinner className="size-4 shrink-0" aria-hidden="true" role={undefined} aria-label={undefined} />
      {children}
    </p>
  )
}
