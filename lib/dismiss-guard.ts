/**
 * Guard against Radix' dismiss-on-outside-click for a drawer/dialog that hosts
 * a Radix `Select`.
 *
 * A Radix Select is MODAL: while its dropdown is open Radix sets
 * `pointer-events: none` on `body`, and DismissableLayer mirrors that onto the
 * HOST layer's own content as well. The browser then hit-tests straight THROUGH
 * the content, so a click aimed at any control inside it lands on the host's
 * OVERLAY — which Radix reads as "outside" and dismisses the host plus every
 * layer behind it. Double-clicking a Select trigger reproduces it every time:
 * click one opens the dropdown, click two tears the whole stack down.
 *
 * The check is GEOMETRIC, not containment-based: containment can never match,
 * because the element under the cursor genuinely *is* the overlay. Only a click
 * landing inside the layer's own box is suppressed, so a deliberate click
 * outside still closes it.
 */

/** Each Radix overlay renders its content as a SIBLING inside the same portal. */
const OVERLAY_TO_CONTENT: Record<string, string> = {
  'drawer-overlay': '[data-slot="drawer-content"]',
  'dialog-overlay': '[data-slot="dialog-content"]',
}

/** Shape shared by Radix' `onPointerDownOutside` / `onInteractOutside`. */
type OutsideEvent = {
  detail: { originalEvent: Event }
  preventDefault: () => void
}

/**
 * How long after the OPENING GESTURE a focus move is still "the menu handing
 * focus back" rather than a real user interaction.
 *
 * Measured end-to-end in the browser (2026-09-04): the last focus hop of the
 * handoff landed ~3.9s after the click on the menu item, because the panel
 * mounts, fetches accounts/members, and only then settles focus. A window
 * sized to the mount (~1s) therefore missed it entirely. 5s covers the whole
 * chain with margin, while a user who deliberately Tabs or clicks away later
 * is far past it.
 */
export const FOCUS_HANDOFF_WINDOW_MS = 5000

/**
 * Suppress the focus handoff that follows opening a non-modal Radix Popover
 * FROM a DropdownMenu item.
 *
 * `PopoverContentNonModal` forgives a focus-outside dismissal only when a
 * `pointerdown` outside preceded it. A menu item open produces no such
 * pointerdown: the menu unmounts, restores focus to its own trigger, and Radix
 * reads that `focusin` as "the user interacted outside" — the popover closed
 * the instant it opened.
 *
 * Deliberately narrow, in three ways:
 *
 * 1. Only `focusin` is suppressed. A click outside still arrives as
 *    `pointerdown` and still closes the popover.
 * 2. Only within FOCUS_HANDOFF_WINDOW_MS of the opening gesture, so a later
 *    Tab-away is never swallowed.
 * 3. The clock starts at the gesture that opened the popover, NOT at mount —
 *    the handoff's last hop lands seconds after the content mounts.
 *
 * A blanket `onFocusOutside` preventDefault would satisfy 1 and 2 but leave the
 * popover unclosable by any focus move, including the Tab a keyboard user
 * relies on.
 */
export function keepOpenDuringFocusHandoff(
  event: { detail: { originalEvent: Event }; preventDefault: () => void },
  openedAt: number,
): void {
  const original = event.detail.originalEvent
  if (original.type !== 'focusin') return
  if (!openedAt) return
  if (Date.now() - openedAt > FOCUS_HANDOFF_WINDOW_MS) return
  event.preventDefault()
}

export function keepOpenDuringRadixDropdown(event: OutsideEvent): void {
  const original = event.detail.originalEvent
  // Focus changes carry no coordinates — leave those alone.
  if (!('clientX' in original)) return
  const { clientX, clientY } = original as MouseEvent

  const target = original.target as HTMLElement | null
  if (!target) return
  const contentSelector = OVERLAY_TO_CONTENT[target.dataset.slot ?? '']
  if (!contentSelector) return

  // A dropdown is open → the original Radix case: the hit-test fell through the
  // content onto the overlay, and the click was aimed at the menu.
  if (document.querySelector('[data-radix-popper-content-wrapper]')) {
    const content = target.parentElement?.querySelector<HTMLElement>(contentSelector)
    suppressIfInside(event, clientX, clientY, content)
    return
  }

  // No dropdown. The overlay itself is a LAYER of its own — the Edit drawer
  // that the carousel opened over itself. Clicking its backdrop is an ordinary
  // click on that drawer's own scrim, which the drawer is entitled to handle,
  // but the carousel behind it is NOT: Radix reads the same pointerdown as
  // "outside the dialog" and dismisses the carousel, so the whole preview morph
  // out from under a click aimed at the drawer's empty margin.
  //
  // Scoped to the DRAWER overlay on purpose. `dialog-overlay` matches too, and
  // the dialog's own content is always mounted, so without this distinction
  // every click on the preview's backdrop would stop closing the preview.
  if (target.dataset.slot !== 'drawer-overlay') return
  if (document.querySelector('[data-slot="drawer-content"]')) event.preventDefault()
}

/** Suppress when the pointer landed within `content`'s box, plus a tolerance. */
function suppressIfInside(
  event: OutsideEvent,
  clientX: number,
  clientY: number,
  content: HTMLElement | null | undefined,
): void {
  const box = content?.getBoundingClientRect()
  if (!box || box.width === 0) return

  const tolerance = 12
  const inside =
    clientX >= box.left - tolerance &&
    clientX <= box.right + tolerance &&
    clientY >= box.top - tolerance &&
    clientY <= box.bottom + tolerance
  if (inside) event.preventDefault()
}
