'use client';

import React, {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  motion,
  AnimatePresence,
  MotionConfig,
  type Transition,
  type Variant,
  type Variants,
} from 'motion/react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { XIcon } from 'lucide-react';

/**
 * Verbatim port of ibelick/motion-primitives' components/core/
 * morphing-dialog.tsx (the component the user picked for "click thumbnail →
 * carousel card"), with three small, documented deviations:
 * - upstream's separate useClickOutside hook is inlined below;
 * - MorphingDialogTrigger additionally accepts `variants` so grid entrance
 *   stagger (parent InView variant propagation) survives the swap from a
 *   plain motion.button;
 * - Escape respects layered dismissal: when a Radix layer sits above this
 *   dialog (detail drawer, AlertDialog) and already consumed the event, the
 *   carousel stays open — Escape peels one layer per press;
 * - repo hygiene: TS strict types, aria-hidden not needed (dialog semantics
 *   are real here).
 */

export type MorphingDialogContextType = {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  uniqueId: string;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
};

const MorphingDialogContext =
  React.createContext<MorphingDialogContextType | null>(null);

/** Exported so host compositions can close from inside their own content. */
export function useMorphingDialog() {
  const context = useContext(MorphingDialogContext);
  if (!context) {
    throw new Error(
      'useMorphingDialog must be used within a MorphingDialogProvider',
    );
  }
  return context;
}

// Inlined from upstream hooks/useClickOutside.ts (file 404s at that path),
// with one deviation: the composition nests PORTALED children (vaul detail
// drawer, Radix dropdown/popover pickers, confirm AlertDialog, a plain Radix
// Dialog) that mount to <body> — OUTSIDE containerRef. Upstream's plain
// !contains(target) test reads every click inside them as "outside" and slams
// the whole carousel shut the moment the user fills a drawer field (repro'd
// 2026-08-27). Overlay markers below identify those legit portal surfaces so
// their clicks don't dismiss.
//
// `[role="dialog"]` covers the Manual Posting form (repro'd 2026-09-24:
// clicking a field inside it tore the Workspace down to its thumbnail).
// Deliberately NOT matched: `[data-slot="dialog-overlay"]` — a click on that
// backdrop belongs to the form's own dismiss, and must still reach the
// Workspace so both close.
const PORTAL_OVERLAY_SELECTOR =
  '[data-vaul-drawer], [data-radix-popper-content-wrapper], [role="alertdialog"], [role="dialog"]'
/**
 * The OVERLAYS of a modal layer stacked ABOVE this dialog.
 *
 * Radix (and vaul, which wraps it) keeps its own layer stack and routes a
 * dismissal to the topmost layer only. This dialog is NOT in that stack — it
 * listens on `document` and merely asks "is the target inside my container?" —
 * so without this check one click outside a nested drawer satisfies both
 * layers and tears down the drawer AND this dialog in the same beat.
 *
 * Matched against the click TARGET, not against `document.querySelector`:
 * Radix dismisses on `pointerdown`, which fires BEFORE this hook's
 * `mousedown`, so by the time we run the drawer above has already flipped its
 * own `data-state` to "closed" — a state-based check never sees the layer it
 * is trying to protect. The overlay element is still on screen at
 * `pointerdown`-time (Radix only unmounts it after the close animation), so
 * asking "did this land on that overlay?" is both order-independent and
 * exactly the question that matters: the click belonged to the layer above.
 *
 * Only OVERLAYS are listed. The layer's own content box is already covered by
 * PORTAL_OVERLAY_SELECTOR, and adding it here would also swallow clicks that
 * legitimately sit on this dialog's own overlay.
 */
const LAYER_ABOVE_OVERLAY_SELECTOR =
  '[data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [data-vaul-overlay]'

/**
 * The pointer's coordinates, from a mouse or touch event.
 *
 * Returns null when the event carries no position (a keyboard-driven focus
 * move, for instance), so the caller can fall back rather than guess.
 */
function pointOf(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  const touch = 'touches' in event ? (event.touches[0] ?? event.changedTouches[0]) : undefined
  const x = touch ? touch.clientX : (event as MouseEvent).clientX
  const y = touch ? touch.clientY : (event as MouseEvent).clientY
  if (typeof x !== 'number' || typeof y !== 'number') return null
  return { x, y }
}

/**
 * The element the user actually aimed at, by COORDINATE.
 *
 * Needed because `event.target` lies while a modal Radix layer is closing.
 * Radix's dismissable layer sets `pointer-events: none` on `<body>` while its
 * layer is open, so the browser hit-tests the press against an inert page and
 * settles on `<html>`. Radix then clears the property in its own CAPTURE-phase
 * listener — before this dialog's bubble listener runs — so by the time this
 * hook inspects the event, the page is live again but `event.target` is still
 * the frozen `<html>` from press time.
 *
 * Measured 2026-09-21 on the Workspace, with a platform row's Post menu open:
 * pressing at a point that `elementFromPoint` resolved to an `<img>` INSIDE the
 * Workspace still delivered `target = <html>`. `contains(<html>)` is false and
 * `closest(PORTAL_OVERLAY_SELECTOR)` finds nothing, so the dialog was torn down
 * — the "semua panel auto morph balik" report. The same held for the Select in
 * the Edit tab.
 *
 * Re-resolving the point is reliable precisely BECAUSE Radix has already
 * restored the page: the coordinates are the user's, and the hit-test at
 * inspection time reflects what they clicked.
 *
 * Returns null when the point cannot be resolved, so the caller falls back to
 * `event.target` rather than guessing.
 */
function elementAtPoint(event: MouseEvent | TouchEvent): Element | null {
  const point = pointOf(event)
  if (!point) return null
  return document.elementFromPoint(point.x, point.y)
}

/**
 * Whether a press landed on an open Radix popper (Select, DropdownMenu,
 * Popover), judged by the popper's BOX rather than by the element under it.
 *
 * Geometric on purpose, the same way `lib/dismiss-guard.ts` judges it, and for
 * the same reason: while a modal popper is open Radix sets `pointer-events:
 * none` on `<body>`, and Safari can then deliver the press with a frozen
 * `<html>` target AND a hit-test that resolves to nothing. Neither witness can
 * see the menu — yet the coordinates are exactly where the item was clicked.
 *
 * Without this, choosing an item in /content's Workspace tore the Workspace
 * back to its thumbnail: the Akun picker in the Auto Schedule tab and Metode
 * Creation in the Edit tab both closed it (reported 2026-10-06, reproduced by
 * dispatching that frozen press). Chromium keeps the hit-test resolvable, which
 * is why only Safari showed it.
 *
 * A click that is genuinely outside the popper still reads as outside, so a
 * deliberate click away still closes this dialog — the popper's own dismiss
 * handles the menu.
 */
function isInsideOpenPopper(event: MouseEvent | TouchEvent): boolean {
  const popper = document.querySelector('[data-radix-popper-content-wrapper]')
  if (!popper) return false
  const point = pointOf(event)
  if (!point) return false
  const box = popper.getBoundingClientRect()
  if (box.width === 0) return false
  const tolerance = 12
  return (
    point.x >= box.left - tolerance &&
    point.x <= box.right + tolerance &&
    point.y >= box.top - tolerance &&
    point.y <= box.bottom + tolerance
  )
}

/**
 * Whether a press landed inside THIS dialog's box while a Radix popper is open.
 *
 * The state that makes this necessary: `pointer-events: none` on `<body>`, set
 * by Radix for every modal popper. With it, BOTH element witnesses above go
 * blind for ANY press — `event.target` freezes to `<html>` and
 * `elementFromPoint` resolves to `<html>` too — so a click aimed at the panel
 * beside the menu is indistinguishable, element-wise, from a click on the
 * sidebar. The dialog's own box is the only witness left.
 *
 * Reported 2026-10-07: in /content's Workspace, dismissing the Akun picker
 * (Auto Schedule) or Metode Creation (Edit) by clicking elsewhere in the panel
 * morphed the whole Workspace back to its thumbnail. Reproduced in BOTH
 * Chromium and WebKit — the blindness is Radix's, not Safari's.
 *
 * Gated on the popper being open, deliberately: with no menu open the element
 * witnesses work, so this can only ever agree with them — leaving it out keeps
 * the no-menu path byte-identical. A press outside the box still closes this
 * dialog, so the sidebar behaves exactly as it does with no menu open.
 */
function isInsideDialogBoxWhilePopperOpen(
  event: MouseEvent | TouchEvent,
  node: HTMLDivElement | null,
): boolean {
  if (!document.querySelector('[data-radix-popper-content-wrapper]')) return false
  const point = pointOf(event)
  if (!point || !node) return false
  const box = node.getBoundingClientRect()
  if (box.width === 0) return false
  return (
    point.x >= box.left &&
    point.x <= box.right &&
    point.y >= box.top &&
    point.y <= box.bottom
  )
}

function useClickOutside(
  ref: React.RefObject<HTMLDivElement | null>,
  onClickOutside: () => void,
) {
  useEffect(() => {
    const handleClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null
      // Layered dismissal, mirroring the Escape handler below: a click that
      // landed on the layer above is that layer's to dismiss — peel one layer.
      if (target instanceof Element && target.closest(LAYER_ABOVE_OVERLAY_SELECTOR)) {
        return
      }
      // INSIDE if either the event's target or the coordinate hit-test lands in
      // this dialog. Both are checked because each can be the wrong one: the
      // target is frozen at press time (see `elementAtPoint`), and the hit-test
      // can miss when the press began on a layer that has since unmounted.
      const hit = elementAtPoint(event)
      const inside =
        (ref.current && (ref.current.contains(target) || (hit !== null && ref.current.contains(hit)))) ||
        false
      // A portal surface is a legitimate part of this dialog even though it is
      // not a DOM descendant.
      const onPortalSurface =
        (target instanceof Element && target.closest(PORTAL_OVERLAY_SELECTOR)) ||
        (hit instanceof Element && hit.closest(PORTAL_OVERLAY_SELECTOR))
      if (!inside && !onPortalSurface) {
        // Last witness: geometry. With a popper open, Radix's `pointer-events:
        // none` on <body> blinds BOTH element witnesses above for every press,
        // so a click on the panel beside the menu looks identical to one on the
        // sidebar. The dialog's own box still knows. See
        // `isInsideDialogBoxWhilePopperOpen`; `isInsideOpenPopper` covers the
        // complementary case of a press ON the menu itself.
        if (isInsideOpenPopper(event)) return
        if (isInsideDialogBoxWhilePopperOpen(event, ref.current)) return
        onClickOutside()
      }
    };
    // Capture, so this runs before Radix's own bubble-phase handlers can mutate
    // the page under us.
    document.addEventListener('mousedown', handleClick, true);
    document.addEventListener('touchstart', handleClick, true);
    return () => {
      document.removeEventListener('mousedown', handleClick, true);
      document.removeEventListener('touchstart', handleClick, true);
    };
  }, [ref, onClickOutside]);
}

export type MorphingDialogProviderProps = {
  children: React.ReactNode;
  transition?: Transition;
};

function MorphingDialogProvider({
  children,
  transition,
}: MorphingDialogProviderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const uniqueId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null!);

  const contextValue = useMemo(
    () => ({
      isOpen,
      setIsOpen,
      uniqueId,
      triggerRef,
    }),
    [isOpen, uniqueId],
  );

  return (
    <MorphingDialogContext.Provider value={contextValue}>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </MorphingDialogContext.Provider>
  );
}

export type MorphingDialogProps = {
  children: React.ReactNode;
  transition?: Transition;
};

export function MorphingDialog({ children, transition }: MorphingDialogProps) {
  return (
    <MorphingDialogProvider>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </MorphingDialogProvider>
  );
}

export type MorphingDialogTriggerProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  triggerRef?: React.RefObject<HTMLButtonElement>;
  /** Entrance variants (e.g. an ancestor InView stagger) passed through. */
  variants?: Variants;
  /**
   * Called alongside the built-in toggle. The Workspace needs to know WHICH
   * card was clicked: it renders a dialog body for that card only, so the
   * caller has to record the selection before the open state flips.
   */
  onTrigger?: () => void;
};

export function MorphingDialogTrigger({
  children,
  className,
  style,
  triggerRef,
  variants,
  onTrigger,
}: MorphingDialogTriggerProps) {
  const { setIsOpen, isOpen, uniqueId } = useMorphingDialog();

  const handleClick = useCallback(() => {
    onTrigger?.();
    setIsOpen(!isOpen);
  }, [isOpen, setIsOpen, onTrigger]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onTrigger?.();
        setIsOpen(!isOpen);
      }
    },
    [isOpen, setIsOpen, onTrigger],
  );

  return (
    <motion.button
      ref={triggerRef}
      layoutId={`dialog-${uniqueId}`}
      className={cn('relative cursor-pointer', className)}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      style={style}
      variants={variants}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-controls={`motion-ui-morphing-dialog-content-${uniqueId}`}
      aria-label={`Open dialog ${uniqueId}`}
    >
      {children}
    </motion.button>
  );
}

export type MorphingDialogContentProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /**
   * The id Motion animates between the trigger and this box.
   *
   * Defaults to the shared `dialog-${uniqueId}`, which morphs the CONTENT BOX
   * itself — right when the box is the thing being enlarged (a small card
   * opening into a larger one, as the upstream examples do).
   *
   * A caller that morphs a DIFFERENT element inside can pass `null` to opt this
   * box out. The Workspace does: its box is the whole viewport, and shrinking
   * that back into a thumbnail dragged every pane with it. There the CARD is
   * the morphing element, so it carries the id instead.
   */
  layoutId?: string | null;
};

export function MorphingDialogContent({
  children,
  className,
  style,
  layoutId,
}: MorphingDialogContentProps) {
  const { setIsOpen, isOpen, uniqueId, triggerRef } = useMorphingDialog();
  const containerRef = useRef<HTMLDivElement>(null!);
  const [firstFocusableElement, setFirstFocusableElement] =
    useState<HTMLElement | null>(null);
  const [lastFocusableElement, setLastFocusableElement] =
    useState<HTMLElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        // Layered dismissal: a nested Radix layer above this dialog (detail
        // drawer, confirm AlertDialog) consumes the first Escape for itself
        // and marks the event defaultPrevented. Only close when no other
        // modal is open, so Escape peels one layer at a time instead of
        // tearing everything down at once.
        !event.defaultPrevented &&
        !document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
        )
      ) {
        setIsOpen(false);
      }
      if (event.key === 'Tab') {
        if (!firstFocusableElement || !lastFocusableElement) return;

        if (event.shiftKey) {
          if (document.activeElement === firstFocusableElement) {
            event.preventDefault();
            lastFocusableElement.focus();
          }
        } else {
          if (document.activeElement === lastFocusableElement) {
            event.preventDefault();
            firstFocusableElement.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [setIsOpen, firstFocusableElement, lastFocusableElement]);

  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
      const focusableElements = containerRef.current?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusableElements && focusableElements.length > 0) {
        setFirstFocusableElement(focusableElements[0] as HTMLElement);
        setLastFocusableElement(
          focusableElements[focusableElements.length - 1] as HTMLElement,
        );
        (focusableElements[0] as HTMLElement).focus();
      }
    } else {
      document.body.classList.remove('overflow-hidden');
      triggerRef.current?.focus();
    }
  }, [isOpen, triggerRef]);

  useClickOutside(containerRef, useCallback(() => {
    if (isOpen) {
      setIsOpen(false);
    }
  }, [isOpen, setIsOpen]));

  return (
    <motion.div
      ref={containerRef}
      layoutId={layoutId === null ? undefined : (layoutId ?? `dialog-${uniqueId}`)}
      className={cn('overflow-hidden', className)}
      style={style}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`motion-ui-morphing-dialog-title-${uniqueId}`}
      aria-describedby={`motion-ui-morphing-dialog-description-${uniqueId}`}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogContainerProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

export function MorphingDialogContainer({ children }: MorphingDialogContainerProps) {
  const { isOpen, uniqueId } = useMorphingDialog();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence mode="sync">
      {isOpen && (
        <>
          <motion.div
            key={`backdrop-${uniqueId}`}
            className="fixed inset-0 h-full w-full bg-white/40 backdrop-blur-xs dark:bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            {children}
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export type MorphingDialogTitleProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

export function MorphingDialogTitle({
  children,
  className,
  style,
}: MorphingDialogTitleProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      layoutId={`dialog-title-container-${uniqueId}`}
      className={className}
      style={style}
      layout
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogSubtitleProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
};

export function MorphingDialogSubtitle({
  children,
  className,
  style,
}: MorphingDialogSubtitleProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      layoutId={`dialog-subtitle-container-${uniqueId}`}
      className={className}
      style={style}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogDescriptionProps = {
  children: React.ReactNode;
  className?: string;
  disableLayoutAnimation?: boolean;
  variants?: {
    initial: Variant;
    animate: Variant;
    exit: Variant;
  };
};

export function MorphingDialogDescription({
  children,
  className,
  variants,
  disableLayoutAnimation,
}: MorphingDialogDescriptionProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.div
      key={`dialog-description-${uniqueId}`}
      layoutId={
        disableLayoutAnimation
          ? undefined
          : `dialog-description-content-${uniqueId}`
      }
      variants={variants}
      className={className}
      initial="initial"
      animate="animate"
      exit="exit"
      id={`dialog-description-${uniqueId}`}
    >
      {children}
    </motion.div>
  );
}

export type MorphingDialogImageProps = {
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
};

export function MorphingDialogImage({
  src,
  alt,
  className,
  style,
}: MorphingDialogImageProps) {
  const { uniqueId } = useMorphingDialog();

  return (
    <motion.img
      src={src}
      alt={alt}
      className={cn(className)}
      layoutId={`dialog-img-${uniqueId}`}
      style={style}
    />
  );
}

export type MorphingDialogCloseProps = {
  children?: React.ReactNode;
  className?: string;
  variants?: {
    initial: Variant;
    animate: Variant;
    exit: Variant;
  };
};

export function MorphingDialogClose({
  children,
  className,
  variants,
}: MorphingDialogCloseProps) {
  const { setIsOpen, uniqueId } = useMorphingDialog();

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, [setIsOpen]);

  return (
    <motion.button
      onClick={handleClose}
      type="button"
      aria-label="Close dialog"
      key={`dialog-close-${uniqueId}`}
      className={cn('absolute top-6 right-6', className)}
      initial="initial"
      animate="animate"
      exit="exit"
      variants={variants}
    >
      {children || <XIcon size={24} />}
    </motion.button>
  );
}
