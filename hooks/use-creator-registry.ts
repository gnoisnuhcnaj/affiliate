'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { CreatorView } from '@/lib/creators'
type Snapshot = { creators: CreatorView[]; error: boolean; loaded: boolean }
const initial: Snapshot = { creators: [], error: false, loaded: false }
let snapshot = initial
let pending: Promise<void> | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const getSnapshot = () => snapshot
const getServerSnapshot = () => initial
async function load() {
  try { const response = await fetch('/api/creators'); if (!response.ok) throw new Error('failed'); const data: { creators: CreatorView[] } = await response.json(); snapshot = { creators: data.creators, error: false, loaded: true } }
  catch { snapshot = { ...snapshot, error: true, loaded: true } }
  listeners.forEach((listener) => listener())
}
export function refreshCreatorRegistry(): Promise<void> {
  if (pending) return pending.then(() => refreshCreatorRegistry())
  pending = load().finally(() => { pending = null })
  return pending
}
export function useCreatorRegistry() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  useEffect(() => { if (!snapshot.loaded && !pending) void refreshCreatorRegistry() }, [])
  return { ...state, reload: refreshCreatorRegistry }
}
