'use client'

import { useCallback, useEffect, useRef } from 'react'

/** Unlock audio only on a user gesture; blocked audio must never interrupt a toast. */
export function useNotificationSound() {
  const context = useRef<AudioContext | null>(null)
  const lastPlayed = useRef(-Infinity)
  useEffect(() => {
    let disposed = false
    const unlock = () => {
      if (disposed || typeof window.AudioContext !== 'function') return
      try {
        context.current ??= new window.AudioContext()
        if (context.current.state === 'suspended') void context.current.resume().catch(() => {})
      } catch { /* Audio is optional when browser policy or hardware rejects it. */ }
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    return () => {
      disposed = true
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock)
      const previous = context.current; context.current = null
      if (previous && previous.state !== 'closed') void previous.close().catch(() => {})
    }
  }, [])
  return useCallback(() => {
    const audio = context.current
    if (!audio || audio.state !== 'running' || document.hidden || performance.now() - lastPlayed.current < 1200) return
    try {
      const oscillator = audio.createOscillator(), gain = audio.createGain()
      const now = audio.currentTime
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(740, now)
      oscillator.frequency.setValueAtTime(880, now + 0.09)
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(0.07, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25)
      oscillator.connect(gain); gain.connect(audio.destination)
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
      oscillator.start(now); oscillator.stop(now + 0.26)
      lastPlayed.current = performance.now()
    } catch { /* Visual notifications remain available without sound. */ }
  }, [])
}
