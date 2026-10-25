'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { DiscussionNotification } from '@/lib/creator-space-types'

export type CreatorSpaceConnection = 'connecting' | 'live' | 'fallback' | 'offline' | 'denied'
type Mode = 'staff' | 'creator'
type Snapshot = { connection: CreatorSpaceConnection; update: number }
const EMPTY: Snapshot = { connection: 'connecting', update: 0 }
const stores = new Map<Mode, ReturnType<typeof createCreatorSpaceStore>>()
export function createCreatorSpaceStore(mode: Mode) {
  let snapshot = EMPTY
  const listeners = new Set<() => void>()
  const messages = new Set<(message: DiscussionNotification) => void>()
  const seen = new Set<string>()
  let stop: (() => void) | undefined
  const emit = (connection: CreatorSpaceConnection, update = false) => { snapshot = { connection, update: snapshot.update + Number(update) }; listeners.forEach(listener => listener()) }
  const start = () => {
    let source: EventSource | null = null
    let tick: ReturnType<typeof setTimeout> | undefined
    let fallback: ReturnType<typeof setInterval> | undefined
    let lastSignal = Date.now(), lastResync = 0, denied = false
    const resync = () => {
      if (tick || denied || document.hidden || !navigator.onLine) return
      tick = setTimeout(() => { tick = undefined; lastResync = Date.now(); emit(snapshot.connection, true) }, 150)
    }
    const stopFallback = () => { clearInterval(fallback); fallback = undefined }
    const degrade = () => {
      if (denied) return
      emit(navigator.onLine ? 'fallback' : 'offline')
      if (!fallback) fallback = setInterval(resync, 20_000 + Math.random() * 5000)
    }
    const connected = () => { lastSignal = Date.now(); emit('live'); stopFallback() }
    const disconnect = () => { source?.close(); source = null }
    const connect = () => {
      if (denied || !navigator.onLine) { degrade(); return }
      disconnect()
      source = new EventSource(mode === 'staff' ? '/api/creator-space/review/events' : '/api/creator-space/events')
      source.addEventListener('resync', () => { connected(); resync() })
      source.addEventListener('change', () => { connected(); resync() })
      source.addEventListener('heartbeat', connected)
      source.addEventListener('unavailable', degrade)
      source.addEventListener('discussion-message', (event: MessageEvent<string>) => {
        connected()
        try {
          const value: unknown = JSON.parse(event.data)
          if (!value || typeof value !== 'object') return
          const message = value as DiscussionNotification
          if (!['messageId', 'submissionId', 'revisionId', 'submissionCode', 'authorName', 'body', 'createdAt'].every(key => typeof (value as Record<string, unknown>)[key] === 'string') || !Number.isSafeInteger(message.sequence) || seen.has(message.messageId)) return
          seen.add(message.messageId)
          if (seen.size > 500) seen.delete(seen.values().next().value!)
          if (!document.hidden) messages.forEach(listener => listener(message))
        } catch { /* Ignore malformed transport events. */ }
      })
      source.addEventListener('access-revoked', () => { denied = true; disconnect(); stopFallback(); clearTimeout(tick); tick = undefined; seen.clear(); emit('denied', true) })
      source.onerror = degrade
    }
    const resume = () => { if (document.hidden || denied) return; resync(); if (!source || Date.now() - lastSignal > 40_000) connect() }
    const offline = () => { disconnect(); degrade() }
    connect()
    const watchdog = setInterval(() => {
      if (document.hidden || denied) return
      if (Date.now() - lastSignal > 40_000) { degrade(); connect() }
      if (Date.now() - lastResync > 60_000) resync()
    }, 15_000)
    window.addEventListener('online', resume); window.addEventListener('offline', offline); window.addEventListener('focus', resume); document.addEventListener('visibilitychange', resume)
    return () => { disconnect(); stopFallback(); clearInterval(watchdog); clearTimeout(tick); window.removeEventListener('online', resume); window.removeEventListener('offline', offline); window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume); seen.clear(); snapshot = EMPTY }
  }
  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (!stop) stop = start()
      return () => { listeners.delete(listener); if (!listeners.size) { stop?.(); stop = undefined } }
    },
    onMessage(listener: (message: DiscussionNotification) => void) { messages.add(listener); return () => { messages.delete(listener) } },
  }
}
function storeFor(mode: Mode) { let store = stores.get(mode); if (!store) { store = createCreatorSpaceStore(mode); stores.set(mode, store) } return store }
export function useCreatorSpaceEvents(mode: Mode, onMessage?: (message: DiscussionNotification) => void) {
  const store = storeFor(mode)
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, () => EMPTY)
  useEffect(() => onMessage ? store.onMessage(onMessage) : undefined, [store, onMessage])
  return snapshot
}
