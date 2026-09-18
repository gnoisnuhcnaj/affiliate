'use client'

import { createPortal } from 'react-dom'
import { useEffect, type ReactNode } from 'react'
import { motion, AnimatePresence, MotionConfig, type Transition } from 'motion/react'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * The Workspace shell (ADR-0028): three fixed-width panes that a thumbnail
 * morphs into.
 *
 * It is a PORTAL OVERLAY, not a replacement for the page, and that is the
 * decision the morph depends on: Motion's shared-layout animation needs the
 * gallery to still be mounted behind it, so the trigger thumbnail keeps its
 * `layoutId` and the expansion has somewhere to return to.
 *
 * Sizes are FIXED percentages, deliberately without a resize handle. ADR-0024
 * measured `react-resizable-panels` v4 on this repo and found `defaultSize`
 * ignored and `minSize` locking a panel dead; the left pane now holds one small
 * card per row, so there is nothing to drag for. The percentages are a starting
 * point to be MEASURED in a browser, not a guess to be trusted (ADR-0025).
 */

const MORPH_TRANSITION: Transition = { type: 'spring', stiffness: 300, damping: 32 }

/** Panel widths as percentages of the workspace box. */
const PANES = { list: '18%', content: '56%', detail: '26%' } as const

export interface WorkspaceShellProps {
  /** Left pane — the library list. */
  list: ReactNode
  /** Centre pane — the selected Content. */
  content: ReactNode
  /** Right pane — the tabbed detail. */
  detail: ReactNode
  /** Header controls rendered to the right of the title. */
  headerActions?: ReactNode
  /** A short label for the header — the selected Content's code. */
  title?: string | null
  onClose: () => void
}

/**
 * The layout itself, with no portal and no motion — so a caller can render it
 * inline. `WorkspaceOverlay` is the morphing host built on top of this.
 */
export function WorkspacePanes({ list, content, detail, headerActions, title, onClose }: WorkspaceShellProps) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        {/* The back control lives in the Workspace header rather than the site
            header: it belongs to this surface, and the site header is shared by
            every page. */}
        <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0">
          <ArrowLeft aria-hidden="true" />
          Kembali ke galeri
        </Button>
        {title && <span className="truncate font-mono text-sm text-muted-foreground">{title}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-2">{headerActions}</div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <section
          style={{ width: PANES.list }}
          className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-[20px] border p-3"
          aria-label="Daftar Content"
        >
          {list}
        </section>
        <section
          style={{ width: PANES.content }}
          className="flex min-h-0 shrink-0 flex-col items-center justify-center overflow-hidden rounded-[20px] border p-3"
          aria-label="Content yang dipilih"
        >
          {content}
        </section>
        <section
          style={{ width: PANES.detail }}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] border p-3"
          aria-label="Rincian Content"
        >
          {detail}
        </section>
      </div>
    </div>
  )
}

/**
 * Hosts `WorkspacePanes` in a portal over the gallery, animating in and out.
 *
 * `visible` drives the mount. The portal itself is only rendered after the
 * client has hydrated — reading `document` during the server pass would throw —
 * and that is tracked without a `mounted` state: a state set from an effect
 * body is a cascading render, and the same job is done by a plain ref.
 */
export function WorkspaceOverlay({
  visible,
  onClose,
  ...panes
}: Omit<WorkspaceShellProps, 'children'> & { visible: boolean }) {
  const hydrated = typeof document !== 'undefined'

  // Escape closes the workspace, unless a Radix layer above it (drawer, confirm
  // dialog) already consumed the key — the same layered-dismissal rule the
  // carousel's morphing dialog uses.
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
      ) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible, onClose])

  if (!hydrated) return null

  return createPortal(
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key="workspace"
          className="fixed inset-0 z-40 flex flex-col bg-background p-4 lg:p-6"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={MORPH_TRANSITION}
        >
          <MotionConfig transition={MORPH_TRANSITION}>
            <div className="min-h-0 flex-1">
              <WorkspacePanes {...panes} onClose={onClose} />
            </div>
          </MotionConfig>
          {/* A second, icon-only close: the back control is a word away in the
              pane header, and this one sits where a dialog's X always is. */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup workspace"
            className={cn(
              'absolute right-4 top-4 rounded-md p-1 text-muted-foreground transition-colors',
              'hover:bg-muted hover:text-foreground',
            )}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
