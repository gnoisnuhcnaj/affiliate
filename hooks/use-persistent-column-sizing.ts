'use client'

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'

const subscribeHydration = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false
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

  // SSR and the first hydration render must both use default widths. React
  // switches to the client snapshot after hydration, then restores preferences.
  const hydrated = useSyncExternalStore(subscribeHydration, clientSnapshot, serverSnapshot)
  const preferenceKey = hydrated ? storageKey : null
  const [store, setStore] = useState<{ key: string | null; sizing: ColumnSizingState }>(() => ({
    key: preferenceKey,
    sizing: readStoredSizing(preferenceKey),
  }))
  if (store.key !== preferenceKey) {
    setStore({ key: preferenceKey, sizing: readStoredSizing(preferenceKey) })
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