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
