const TABBABLE =
  ':is(a[href], button, input, select, textarea, [tabindex]):not([disabled], [tabindex="-1"], [type="hidden"])'

/**
 * The close button now sits first in the markup, so opening a panel would focus
 * it. Focus the first real control instead, as before the button moved.
 */
export function focusPastCloseButton(event: Event, closeSlot: string) {
  if (event.defaultPrevented || !(event.currentTarget instanceof HTMLElement)) return
  for (const element of event.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)) {
    if (element.dataset.slot === closeSlot) continue
    element.focus({ preventScroll: true })
    if (document.activeElement === element) {
      event.preventDefault()
      return
    }
  }
}
