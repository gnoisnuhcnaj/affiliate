'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import type { Transition, Variants } from 'motion/react'
import { useSidebar } from '@/components/ui/sidebar'
import {
  MorphingDialog,
  MorphingDialogContainer,
  MorphingDialogContent,
  MorphingDialogTitle,
  MorphingDialogTrigger,
  useMorphingDialog,
} from '@/components/core/morphing-dialog'

/**
 * The gallery card that morphs into the Workspace (ADR-0028).
 *
 * Same machinery as `ProductCarouselMorph` — Motion shared layout, so the
 * expansion starts from the thumbnail that was actually clicked and returns to
 * it on close. What differs is the destination: that one opens the Content
 * preview, this one opens the three panes.
 *
 * The morph target is the whole Workspace box. Morphing only the centre pane
 * would look better and is deliberately not done: it would put the shared
 * `layoutId` on an element inside a portal the provider does not own, which is
 * the kind of cross-portal layout animation that fails silently.
 *
 * One of these is mounted PER CARD, and only the clicked card's dialog opens —
 * the caller decides which by rendering `Workspace` only for that one. A card
 * without it renders its trigger and nothing else, so no dialog is ever mounted
 * for a card nobody opened.
 */

const MORPH_TRANSITION: Transition = { type: 'spring', stiffness: 300, damping: 32 }

/** The dialog body, or a function of the shared-layout id it should morph. */
type WorkspaceMorphChildren = ReactNode | ((morphLayoutId: string) => ReactNode)

/**
 * Opens the dialog once, on mount — the trigger was clicked, so this IS the
 * open state.
 *
 * `onceRef` is not belt-and-braces: React StrictMode mounts effects twice in
 * development, and `setIsOpen(true)` twice is idempotent so it would be
 * harmless there. It matters because the effect must NOT re-run when the
 * provider's `setIsOpen` identity changes, which would reopen a dialog the user
 * just closed.
 */
function OpenOnMount() {
  const { setIsOpen } = useMorphingDialog()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    setIsOpen(true)
  }, [setIsOpen])
  return null
}

/**
 * Resolves the shared-layout id for the morphing element.
 *
 * A child component because `useMorphingDialog()` only works INSIDE the
 * provider — calling it in `WorkspaceMorph` itself would throw.
 */
function WorkspaceBody({ children }: { children: WorkspaceMorphChildren }) {
  const { uniqueId } = useMorphingDialog()
  // `children` may be the element itself, or a factory the caller wrote to
  // receive the id — the shape `renderWorkspace` returns when the caller wants
  // the id on its own element (the centre pane) instead of on this box.
  const resolved =
    typeof children === 'function'
      ? (children as (morphLayoutId: string) => ReactNode)(`dialog-${uniqueId}`)
      : children
  return <>{resolved}</>
}

export function WorkspaceMorph({
  card,
  cardClassName,
  cardVariants,
  label,
  onSelect,
  children,
}: {
  card: ReactNode
  cardClassName?: string
  cardVariants?: Variants
  /** Screen-reader name for the dialog — the Content code. */
  label: string
  /** Records which card was clicked, before the dialog opens. */
  onSelect: () => void
  /**
   * Rendered only when this card is the selected one; absent = trigger only.
   *
   * Receives the shared-layout id so the caller can put it on the element that
   * should morph — the centre pane — instead of on this whole box.
   */
  children?: WorkspaceMorphChildren
}) {
  const open = Boolean(children)
  // Mirrors the sidebar's own gap element on desktop: full width when expanded,
  // and the icon rail plus its padding when collapsed. On mobile the sidebar is
  // a sheet overlay rather than a fixed left rail, so Workspace spans from 0.
  const { state: sidebarState, isMobile } = useSidebar()
  const sidebarGap = isMobile
    ? '0px'
    : sidebarState === 'collapsed'
      ? 'calc(var(--sidebar-width-icon) + 1rem)'
      : 'var(--sidebar-width)'

  return (
    <MorphingDialog transition={MORPH_TRANSITION}>
      {open && <OpenOnMount />}
      <MorphingDialogTrigger className={cardClassName} variants={cardVariants} onTrigger={onSelect}>
        {card}
      </MorphingDialogTrigger>
      {open && (
        <MorphingDialogContainer>
          <MorphingDialogContent
            // The Workspace fills what is LEFT of the sidebar, not the viewport.
            //
            // It has to carry that offset itself: the overlay is portaled to
            // `document.body`, which is OUTSIDE the sidebar wrapper where
            // `SidebarProvider` sets its CSS vars — so `var(--sidebar-width)`
            // resolves to nothing here and the overlay would cover the sidebar.
            // `useSidebar()` still works, because React context crosses the
            // portal even though the DOM does not.
            style={{ left: sidebarGap, right: 0 }}
            // No background and no padding of its own: this box is the whole
            // viewport, so an opaque fill here would hide the gallery for the
            // entire flight and the card would travel across a blank page. The
            // white surface lives INSIDE, in `WorkspacePanes`, as a layer that
            // fades on its own — and the gutter moved there with it, since
            // padding here would leave a ring the sheet could not cover.
            className="fixed inset-y-0 max-w-none gap-0 overflow-visible rounded-none border-0 shadow-none ring-0"
            // The CARD morphs, not this box — see WorkspaceContent. Morphing the
            // viewport-sized box dragged all three panes along and, on close,
            // shrank the whole Workspace into one thumbnail: the "weird morph"
            // the operator reported.
            layoutId={null}
          >
            <MorphingDialogTitle className="sr-only">Workspace: {label}</MorphingDialogTitle>
            <WorkspaceBody>{children}</WorkspaceBody>
          </MorphingDialogContent>
        </MorphingDialogContainer>
      )}
    </MorphingDialog>
  )
}
