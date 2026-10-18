'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { RegisteredTag } from '@/lib/tag-registry'

type Snapshot = { tags: RegisteredTag[]; error: boolean; loaded: boolean }
const initial: Snapshot = { tags: [], error: false, loaded: false }
let snapshot = initial
let pending: Promise<void> | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const getSnapshot = () => snapshot
const getServerSnapshot = () => initial
async function load() {
  try {
    const response = await fetch('/api/tags')
    if (!response.ok) throw new Error('failed')
    const data: { tags: RegisteredTag[] } = await response.json()
    snapshot = { tags: data.tags, error: false, loaded: true }
  } catch { snapshot = { ...snapshot, error: true, loaded: true } }
  listeners.forEach((listener) => listener())
}
export function refreshTagRegistry(): Promise<void> {
  if (pending) return pending.then(() => refreshTagRegistry())
  pending = load().finally(() => { pending = null })
  return pending
}
export function useTagRegistry() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  useEffect(() => { if (!snapshot.loaded && !pending) void refreshTagRegistry() }, [])
  return { ...state, reload: refreshTagRegistry }
}
