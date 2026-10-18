'use client'

import { useEffect, useState } from 'react'

export type CreatorSpaceConnection = 'connecting' | 'live' | 'fallback' | 'offline' | 'denied'
export function useCreatorSpaceEvents(mode: 'staff' | 'freelancer') {
  const [connection, setConnection] = useState<CreatorSpaceConnection>('connecting')
  const [update, setUpdate] = useState(0)
  useEffect(() => {
    let source: EventSource | null = null
    let tick: ReturnType<typeof setTimeout> | undefined
    let fallback: ReturnType<typeof setInterval> | undefined
    let lastSignal = Date.now()
    let denied = false
    let lastResync = 0
    const resync = () => {
      if (tick || denied || document.hidden || !navigator.onLine) return
      tick = setTimeout(() => { tick = undefined; lastResync = Date.now(); setUpdate((value) => value + 1) }, 150)
    }
    const stopFallback = () => { clearInterval(fallback); fallback = undefined }
    const degrade = () => {
      if (denied) return
      setConnection(navigator.onLine ? 'fallback' : 'offline')
      if (!fallback) fallback = setInterval(resync, 20_000 + Math.random() * 5000)
    }
    const connected = () => {
      lastSignal = Date.now()
      setConnection('live'); stopFallback()
    }
    const disconnect = () => { source?.close(); source = null }
    const connect = () => {
      if (denied || !navigator.onLine) { degrade(); return }
      disconnect()
      source = new EventSource(mode === 'staff' ? '/api/freelance-review/events' : '/api/freelance/events')
      source.addEventListener('resync', () => { connected(); resync() })
      source.addEventListener('change', () => { connected(); resync() })
      source.addEventListener('heartbeat', connected)
      source.addEventListener('unavailable', degrade)
      source.addEventListener('access-revoked', () => { denied = true; disconnect(); stopFallback(); setConnection('denied'); setUpdate((value) => value + 1) })
      source.onerror = degrade // EventSource reconnects with cookies automatically.
    }
    const resume = () => {
      if (document.hidden || denied) return
      resync()
      if (!source || Date.now() - lastSignal > 40_000) connect()
    }
    const offline = () => { disconnect(); degrade() }
    connect()
    // Also reconciles silent missed notifications while the transport stays healthy.
    const watchdog = setInterval(() => {
      if (document.hidden || denied) return
      if (Date.now() - lastSignal > 40_000) { degrade(); connect() }
      if (Date.now() - lastResync > 60_000) resync()
    }, 15_000)
    window.addEventListener('online', resume)
    window.addEventListener('offline', offline)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      disconnect(); stopFallback(); clearInterval(watchdog); clearTimeout(tick)
      window.removeEventListener('online', resume); window.removeEventListener('offline', offline); window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume)
    }
  }, [mode])
  return { connection, update }
}
