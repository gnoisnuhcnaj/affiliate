'use client'

import { useCallback, useMemo, useState } from 'react'
import type { ColumnSizingState, OnChangeFn } from '@tanstack/react-table'

/**
 * Column widths that survive a reload, per person.
 *
 * Widths are a preference, not a setting of the app: the operator who reads
 * Caption all day wants it wide, the one who only scans links wants THAT wide,
 * and neither should have to drag handles back after every reload (2026-10-01).
 *
 * Per-USER storage, not per-browser-tab. The key is built from the signed-in
 * member's id, so a shared machine — the ops laptop — keeps each person's own
 * layout instead of whichever person sat down last.
 *
 * Keyed on the id AFTER it resolves, not before: the first render happens
 * before the session is known, and writing the anonymous layout to a shared key
 * would hand it to whoever opened the app next. So the read is deferred until
 * the id is in hand, which also means one less render than "read anonymous,
 * then swap when the id arrives".
 *
 * Write failures (private mode, quota) are swallowed on purpose: a browser
 * that cannot remember is still perfectly usable, and a thrown error here would
 * take the whole table down over a cosmetic preference.
 */
export function usePersistentColumnSizing(
  tableId: string,
  userId: string | null | undefined,
): {
  columnSizing: ColumnSizingState
  onColumnSizingChange: OnChangeFn<ColumnSizingState>
} {
  // The storage key, derived rather than stored: it changes exactly when the
  // person changes, which is the one thing the change handler needs to know and
  // the one thing a ref would have to be mutated during render to carry.
  const storageKey = useMemo(
    () => (userId ? `affiliate:${tableId}:sizing:${userId}` : null),
    [tableId, userId],
  )

  /**
   * The stored widths, plus the key they came from.
   *
   * The read happens in a LAZY INITIALIZER rather than in an effect, so the
   * widths are already in the table's first paint — no flash of default widths
   * that snap to the right ones a frame later, and no setState-in-effect (which
   * the repo's lint rightly flags, as it costs a second render on every mount).
   *
   * `loadedFrom` is what makes that safe across a person change: the key is
   * compared during RENDER, and React discards a render that calls
   * `setState` while building state of the same component — the documented
   * "adjusting state when props change" pattern. So a logout/login swap
   * re-reads from the new key instead of keeping the previous person's widths.
   */
  const [store, setStore] = useState<{ key: string | null; sizing: ColumnSizingState }>(() => ({
    key: storageKey,
    sizing: readStoredSizing(storageKey),
  }))
  if (store.key !== storageKey) {
    setStore({ key: storageKey, sizing: readStoredSizing(storageKey) })
  }

  const onColumnSizingChange = useCallback<OnChangeFn<ColumnSizingState>>(
    (updater) => {
      setStore((prev) => {
        const next = typeof updater === 'function' ? updater(prev.sizing) : updater
        if (storageKey) {
          try {
            window.localStorage.setItem(storageKey, JSON.stringify(next))
          } catch {
            // Storage unavailable. The width still applies for this session.
          }
        }
        return { key: storageKey, sizing: next }
      })
    },
    [storageKey],
  )

  return { columnSizing: store.sizing, onColumnSizingChange }
}

/**
 * The widths stored under `key`, or `{}`.
 *
 * Never throws: a browser in private mode, a full quota, or hand-edited JSON
 * all degrade to "no stored widths", which leaves the column defaults in each
 * def — a working layout. A cosmetic preference is never worth taking the
 * table down.
 */
function readStoredSizing(key: string | null): ColumnSizingState {
  if (!key || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    // Guard the shape: hand-edited or stale-format storage must not hand the
    // table a non-object and break every column lookup downstream.
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as ColumnSizingState)
      : {}
  } catch {
    return {}
  }
}