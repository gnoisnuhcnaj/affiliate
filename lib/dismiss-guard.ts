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

  // No Radix dropdown open → an ordinary outside click; let it close.
  if (!document.querySelector('[data-radix-popper-content-wrapper]')) return

  const content = target.parentElement?.querySelector<HTMLElement>(contentSelector)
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
