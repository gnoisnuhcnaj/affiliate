'use client'

import { type ComponentProps, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Accordion as AccordionPrimitive } from 'radix-ui'
import { ChevronDown, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { EASE_OUT } from '@/components/motion-provider'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'

export type ComputerOs = 'windows'
export type PhoneBrand = 'samsung' | 'iphone' | 'xiaomi' | 'android'
export type AgentClientKind = 'antigravity' | 'claude' | 'codex'

const SYNC_PHASE_INTERVAL_MS = 8000

let syncPhaseState: 0 | 1 = 0
const syncPhaseListeners = new Set<() => void>()
let syncPhaseIntervalId: ReturnType<typeof setInterval> | null = null

function notifySyncPhaseListeners() {
  syncPhaseListeners.forEach((listener) => listener())
}

function subscribeSyncPhase(listener: () => void): () => void {
  syncPhaseListeners.add(listener)
  if (syncPhaseListeners.size === 1 && typeof window !== 'undefined') {
    syncPhaseIntervalId = setInterval(() => {
      syncPhaseState = syncPhaseState === 0 ? 1 : 0
      notifySyncPhaseListeners()
    }, SYNC_PHASE_INTERVAL_MS)
  }
  return () => {
    syncPhaseListeners.delete(listener)
    if (syncPhaseListeners.size === 0 && syncPhaseIntervalId !== null) {
      clearInterval(syncPhaseIntervalId)
      syncPhaseIntervalId = null
    }
  }
}

function getSyncPhaseSnapshot(): 0 | 1 {
  return syncPhaseState
}

/** Immediately flips all ConnectedSyncText indicators to the "Synced ..." frame after a manual sync check completes. */
export function showSyncedPhaseNow() {
  syncPhaseState = 1
  if (syncPhaseIntervalId !== null && typeof window !== 'undefined') {
    clearInterval(syncPhaseIntervalId)
    syncPhaseIntervalId = setInterval(() => {
      syncPhaseState = syncPhaseState === 0 ? 1 : 0
      notifySyncPhaseListeners()
    }, SYNC_PHASE_INTERVAL_MS)
  }
  notifySyncPhaseListeners()
}

/**
 * Formats an ISO timestamp into a short relative English sync label ("Synced just now", "Synced 4m ago", "Synced 2h ago").
 */
export function formatRelativeSyncedLabel(
  isoString: string | null | undefined,
  nowMs = Date.now(),
): string {
  if (!isoString) return 'Synced'
  const parsed = Date.parse(isoString)
  if (!Number.isFinite(parsed)) return 'Synced'
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000))
  if (diffSec < 60) return 'Synced just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `Synced ${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `Synced ${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  return `Synced ${diffDay}d ago`
}

export function getPhoneBrand(nameAndModel: string | null | undefined): PhoneBrand {
  const haystack = nameAndModel ?? ''
  if (/(^|\s)(sm-|galaxy|s2\d|a3\d|a5\d|samsung)/i.test(haystack)) {
    return 'samsung'
  }
  if (/(^|\s)(iphone|ios|apple)/i.test(haystack)) {
    return 'iphone'
  }
  if (/(^|\s)(23129|redmi|xiaomi|poco|mi\b)/i.test(haystack)) {
    return 'xiaomi'
  }
  return 'android'
}

export function inferAgentClientKind(clientName: string | null | undefined): AgentClientKind {
  const lower = (clientName ?? '').toLowerCase()
  if (lower.includes('claude')) return 'claude'
  if (lower.includes('codex') || lower.includes('openai')) return 'codex'
  return 'antigravity'
}

export function maskKtpNumber(value: string | null | undefined): string {
  if (!value) return '—'
  const digits = value.replace(/\s+/g, '')
  if (!digits) return '—'
  if (digits.length <= 8) return '•'.repeat(digits.length)
  return `${digits.slice(0, 4)}${'•'.repeat(digits.length - 8)}${digits.slice(-4)}`
}

/** Never shows the value: it can be a connection address that gives access to the website. */
export function copyWithToast(value: string, label: string) {
  const failed = () => toast.error(`${label} belum tersalin. Coba lagi.`)
  if (!navigator.clipboard?.writeText) return failed()
  void navigator.clipboard.writeText(value).then(() => toast.success(`${label} disalin.`), failed)
}

export function ConnectedSyncText({
  syncLabel,
  isSyncing = false,
  stagger = 0,
  align = 'end',
  className,
}: {
  syncLabel: string
  isSyncing?: boolean
  stagger?: number
  align?: 'start' | 'end'
  className?: string
}) {
  const phase = useSyncExternalStore(subscribeSyncPhase, getSyncPhaseSnapshot, () => 0)
  const reduceMotion = useReducedMotion() ?? false
  const activeKey = isSyncing ? 'syncing' : phase === 0 ? 'connected' : 'synced'
  const enterState = reduceMotion
    ? { opacity: 0 }
    : { opacity: 0, transform: 'translateY(100%)', filter: 'blur(1px)' }
  const activeState = reduceMotion
    ? { opacity: 1 }
    : { opacity: 1, transform: 'translateY(0%)', filter: 'blur(0px)' }
  const exitState = reduceMotion
    ? { opacity: 0 }
    : { opacity: 0, transform: 'translateY(-100%)', filter: 'blur(1px)' }
  const flipTransition = reduceMotion
    ? { duration: 0.25, ease: EASE_OUT }
    : { duration: 0.4, delay: isSyncing ? 0 : stagger * 0.06, ease: EASE_OUT }

  return (
    <span
      className={cn(
        'inline-grid h-4 shrink-0 items-center overflow-hidden',
        align === 'start' ? 'justify-items-start' : 'justify-items-end',
        className,
      )}
    >
      <AnimatePresence initial={false}>
        {activeKey === 'syncing' ? (
          <motion.span
            key="syncing"
            initial={enterState}
            animate={
              reduceMotion
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    transform: 'translateY(0%)',
                    filter: 'blur(0px)',
                    backgroundPosition: ['180% 0%', '-40% 0%'],
                  }
            }
            exit={exitState}
            transition={{
              opacity: { duration: 0.45, ease: EASE_OUT },
              transform: { duration: 0.45, ease: EASE_OUT },
              filter: { duration: 0.45, ease: EASE_OUT },
              backgroundPosition: { duration: 2.4, repeat: Infinity, ease: 'linear' },
            }}
            style={
              reduceMotion
                ? undefined
                : {
                    backgroundImage:
                      'linear-gradient(110deg, #10b981 30%, #d1fae5 50%, #10b981 70%)',
                    backgroundSize: '220% 100%',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }
            }
            className="[grid-area:1/1] text-xs leading-4 font-medium whitespace-nowrap text-success"
          >
            Syncing…
          </motion.span>
        ) : activeKey === 'connected' ? (
          <motion.span
            key="connected"
            initial={enterState}
            animate={activeState}
            exit={exitState}
            transition={flipTransition}
            className="[grid-area:1/1] text-xs leading-4 font-medium whitespace-nowrap text-success"
          >
            Connected
          </motion.span>
        ) : (
          <motion.span
            key="synced"
            initial={enterState}
            animate={activeState}
            exit={exitState}
            transition={flipTransition}
            className="[grid-area:1/1] text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {syncLabel}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

export function PlatformLogoMark({
  platform,
  size = 'sm',
  className,
}: {
  platform: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
}) {
  const logoSrc = platformLogo(platform)
  const px = size === 'lg' ? 24 : size === 'md' ? 20 : 16
  const dim = size === 'lg' ? 'size-6' : size === 'md' ? 'size-5' : 'size-4'

  if (!logoSrc) {
    return (
      <Smartphone
        aria-hidden="true"
        className={cn(dim, 'shrink-0 text-muted-foreground', className)}
      />
    )
  }

  return (
    <Image
      src={logoSrc}
      alt=""
      aria-hidden="true"
      width={px}
      height={px}
      unoptimized
      className={cn(
        dim,
        'shrink-0 object-contain',
        logoInvertsOnDark(platform) && 'dark:invert',
        className,
      )}
    />
  )
}

export function ComputerOsTile({
  os = 'windows',
  online = true,
  size = 'sm',
  className,
}: {
  os?: ComputerOs
  online?: boolean
  size?: 'xs' | 'sm' | 'default'
  className?: string
}) {
  const dim = size === 'default' ? 'size-6' : size === 'sm' ? 'size-5' : 'size-4'
  return (
    <span
      aria-hidden="true"
      data-os={os}
      className={cn('inline-flex shrink-0 items-center justify-center', dim, className)}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={cn('size-full text-[#0078D4]', !online && 'opacity-50')}
      >
        <rect x="2.5" y="2.5" width="8.6" height="8.6" rx="1.2" fill="currentColor" />
        <rect x="12.9" y="2.5" width="8.6" height="8.6" rx="1.2" fill="currentColor" />
        <rect x="2.5" y="12.9" width="8.6" height="8.6" rx="1.2" fill="currentColor" />
        <rect x="12.9" y="12.9" width="8.6" height="8.6" rx="1.2" fill="currentColor" />
      </svg>
    </span>
  )
}

export function PhoneBrandTile({
  brand,
  online = true,
  size = 'sm',
  className,
}: {
  brand: PhoneBrand
  online?: boolean
  size?: 'xs' | 'sm' | 'default'
  className?: string
}) {
  const slot = size === 'default' ? 'h-6 w-10' : size === 'sm' ? 'h-5 w-8' : 'h-4 w-7'

  if (brand === 'samsung') {
    const dim = size === 'default' ? 'h-5 w-10' : size === 'sm' ? 'h-4 w-8' : 'h-4 w-7'
    return (
      <span
        aria-hidden="true"
        className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
      >
        <svg
          viewBox="0 0 40 20"
          aria-hidden="true"
          className={cn(dim, !online && 'opacity-50')}
        >
          <ellipse
            cx="20"
            cy="10"
            rx="18.5"
            ry="8.2"
            transform="rotate(-10 20 10)"
            fill="#1D4ED8"
          />
          <text
            x="20"
            y="10.3"
            textAnchor="middle"
            dominantBaseline="central"
            fill="#FFFFFF"
            fontFamily="system-ui, -apple-system, BlinkMacSystemFont, sans-serif"
            fontWeight="800"
            fontSize="5.8"
            letterSpacing="0.45"
          >
            SAMSUNG
          </text>
        </svg>
      </span>
    )
  }

  if (brand === 'iphone') {
    const dim = size === 'default' ? 'size-6' : size === 'sm' ? 'size-5' : 'size-4'
    return (
      <span
        aria-hidden="true"
        className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={cn(dim, 'text-foreground', !online && 'opacity-50')}
        >
          <path
            fill="currentColor"
            d="M16.365 12.63c-.022-2.208 1.803-3.272 1.885-3.322-1.028-1.503-2.627-1.709-3.195-1.731-1.358-.138-2.656.803-3.345.803-.69 0-1.752-.784-2.882-.763-1.48.022-2.848.862-3.61 2.189-1.542 2.674-.394 6.632 1.106 8.802.734 1.06 1.608 2.25 2.757 2.207 1.108-.044 1.526-.716 2.864-.716 1.339 0 1.715.716 2.885.694 1.192-.022 1.946-1.08 2.674-2.144.844-1.233 1.191-2.428 1.212-2.49-.027-.012-2.329-.894-2.351-3.529ZM14.17 6.136c.61-.74 1.022-1.768.909-2.796-.88.036-1.946.586-2.577 1.325-.565.653-1.06 1.701-.927 2.707.982.076 1.985-.497 2.595-1.236Z"
          />
        </svg>
      </span>
    )
  }

  if (brand === 'xiaomi') {
    const dim = size === 'default' ? 'size-6' : size === 'sm' ? 'size-5' : 'size-4'
    return (
      <span
        aria-hidden="true"
        className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={cn(dim, !online && 'opacity-50')}
        >
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#FF6900" />
          <path
            fill="#FFFFFF"
            d="M6.2 15.8V8.8h4.9c1.35 0 2.2.85 2.2 2.2v4.8h-1.85v-4.45c0-.45-.28-.73-.73-.73H8.05v5.18H6.2Zm3.15 0v-3.7h1.75v3.7H9.35Z"
          />
          <path fill="#FFFFFF" d="M15.15 15.8V8.8H17v7h-1.85Z" />
        </svg>
      </span>
    )
  }

  const dim = size === 'default' ? 'size-5' : 'size-4'
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
    >
      <Smartphone className={cn(dim, online ? 'text-success' : 'text-muted-foreground')} />
    </span>
  )
}

export function AgentBrandTile({
  clientKind,
  size = 'default',
  className,
}: {
  clientKind: AgentClientKind
  size?: 'xs' | 'sm' | 'default'
  className?: string
}) {
  const slot = size === 'default' ? 'h-6 w-10' : size === 'sm' ? 'h-5 w-8' : 'h-4 w-7'
  const dim = size === 'default' ? 'size-6' : size === 'sm' ? 'size-5' : 'size-4'

  if (clientKind === 'claude') {
    return (
      <span
        aria-hidden="true"
        className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className={dim}>
          <g stroke="#D97757" strokeWidth="2.15" strokeLinecap="round">
            <line x1="12" y1="2.8" x2="12" y2="21.2" />
            <line x1="2.8" y1="12" x2="21.2" y2="12" />
            <line x1="5.5" y1="5.5" x2="18.5" y2="18.5" />
            <line x1="18.5" y1="5.5" x2="5.5" y2="18.5" />
            <line x1="7.4" y1="3.8" x2="16.6" y2="20.2" />
            <line x1="20.2" y1="7.4" x2="3.8" y2="16.6" />
          </g>
          <circle cx="12" cy="12" r="2.6" fill="#D97757" />
        </svg>
      </span>
    )
  }

  if (clientKind === 'codex') {
    return (
      <span
        aria-hidden="true"
        className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(dim, 'text-foreground')}>
          <rect
            x="2.5"
            y="3.5"
            width="19"
            height="17"
            rx="4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path
            d="M7.5 9.2 10.6 12l-3.1 2.8M12.6 14.8h3.9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center', slot, className)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className={dim}>
        <path
          fill="#4F46E5"
          d="M12 2.2c.45 4.42 2.98 6.95 7.4 7.4-4.42.45-6.95 2.98-7.4 7.4-.45-4.42-2.98-6.95-7.4-7.4 4.42-.45 6.95-2.98 7.4-7.4Z"
        />
        <path
          fill="#2563EB"
          d="M18.4 14.6c.22 2.02 1.36 3.16 3.38 3.38-2.02.22-3.16 1.36-3.38 3.38-.22-2.02-1.36-3.16-3.38-3.38 2.02-.22 3.16-1.36 3.38-3.38Z"
        />
      </svg>
    </span>
  )
}

/**
 * Smooth nested Radix Accordion primitives (`forceMount` + direct-child CSS `grid-rows-[0fr]` -> `grid-rows-[1fr]`)
 * so nested accordions expand/collapse smoothly in 200ms without jumping or breaking inner triggers.
 */
export function SmoothAccordion({
  className,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Root>) {
  return (
    <AccordionPrimitive.Root
      data-slot="smooth-accordion"
      className={cn('flex w-full flex-col gap-2', className)}
      {...props}
    />
  )
}

export function SmoothAccordionItem({
  className,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      data-slot="smooth-accordion-item"
      className={cn('rounded-xl border border-border bg-card px-4', className)}
      {...props}
    />
  )
}

export function SmoothAccordionTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="smooth-accordion-trigger"
        className={cn(
          'group/smooth-acc flex flex-1 items-center justify-between gap-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]/smooth-acc:rotate-180"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

export function SmoothAccordionContent({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content
      data-slot="smooth-accordion-content"
      forceMount
      className="data-[state=open]:[&>[data-slot=smooth-accordion-collapse]]:visible data-[state=open]:[&>[data-slot=smooth-accordion-collapse]]:grid-rows-[1fr] data-[state=open]:[&>[data-slot=smooth-accordion-collapse]]:opacity-100"
      {...props}
    >
      <div
        data-slot="smooth-accordion-collapse"
        className="invisible grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity,visibility] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cn('pt-1 pb-3', className)}>{children}</div>
        </div>
      </div>
    </AccordionPrimitive.Content>
  )
}
