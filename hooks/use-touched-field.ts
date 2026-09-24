'use client'

import { useCallback, useMemo, useState } from 'react'

/**
 * When a field's problem is allowed to become visible (2026-09-24).
 *
 * The long-standing rule in this app was "the submit button is never disabled
 * for an empty form; clicking it marks `attempted` and shows the errors". That
 * is right about the BUTTON, and wrong about the MESSAGE: someone who types a
 * bad Shopee link and moves on gets no word about it until they try to submit.
 *
 * Blur is the natural moment — "you are done with this field, here is what I
 * make of it" — and it fires exactly when the eye is on the next control.
 *
 * TWO flags, because Radix autofocuses the first field when a dialog mounts.
 * A bare `onBlur` fires from that focus-in/focus-out pair and greets an
 * untouched form with "wajib diisi" before a keystroke. `edited` is the gate:
 * it turns true only from typing or pasting, never from focus moving on its
 * own. `attempted` still forces the message visible, so the submit path is
 * unchanged.
 */
export interface TouchedField {
  /** Spread onto the input: marks the field edited, and blurs to touched. */
  handlers: {
    onChange: (value: string) => void
    onBlur: () => void
  }
  /** Spread onto the Field wrapper: `true` when invalid, absent otherwise. */
  invalid: (problem: unknown, attempted: boolean) => true | undefined
  /** True when the message should be shown. */
  show: (problem: unknown, attempted: boolean) => boolean
  /** Clears both flags — call when the form is reset or the dialog reopens. */
  reset: () => void
  /**
   * Marks the field touched outright, with no `edited` gate.
   *
   * For controls that have no typing phase — a Select, a Popover combobox, a
   * checkbox group. Their deliberate pick IS the completion, so there is no
   * blur to wait for; `handlers.onBlur` would be useless there because `edited`
   * is still false within the tick the pick is handled.
   */
  markTouched: () => void
}

export function useTouchedField(onChange: (value: string) => void): TouchedField {
  const [edited, setEdited] = useState(false)
  const [touched, setTouched] = useState(false)

  const handleChange = useCallback(
    (value: string) => {
      setEdited(true)
      onChange(value)
    },
    [onChange],
  )

  const handleBlur = useCallback(() => {
    if (edited) setTouched(true)
  }, [edited])

  const show = useCallback(
    (problem: unknown, attempted: boolean) => (touched || attempted) && problem != null && problem !== false,
    [touched],
  )

  const reset = useCallback(() => {
    setEdited(false)
    setTouched(false)
  }, [])

  /** No `edited` gate — see the interface note. */
  const markTouched = useCallback(() => setTouched(true), [])

  // Memoized so the RESULT is a stable reference. The reseed effects in the
  // dialogs call `reset()` from inside `useEffect`, and this object used to be a
  // fresh literal every render — listing it in the deps re-ran that effect on
  // every keystroke, wiping the field the operator was typing into.
  return useMemo(
    () => ({
      handlers: { onChange: handleChange, onBlur: handleBlur },
      // `|| undefined` so a false result leaves the attribute off entirely rather
      // than rendering data-invalid="false", which `Field` reads as invalid.
      invalid: (problem: unknown, attempted: boolean) => show(problem, attempted) || undefined,
      show,
      reset,
      markTouched,
    }),
    [handleChange, handleBlur, show, reset, markTouched],
  )
}
