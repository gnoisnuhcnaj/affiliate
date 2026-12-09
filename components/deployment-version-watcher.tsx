'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import {
  canAutoReloadForDeployment,
  isChunkLoadFailureMessage,
  isUserBusyEditing,
  markAutoReloadForDeployment,
  normalizeDeploymentId,
  readBootDeploymentId,
} from '@/lib/deployment-version'

const DEFAULT_POLL_INTERVAL_MS = 5 * 60_000
const DEFAULT_MIN_CHECK_INTERVAL_MS = 60_000
const UPDATE_TOAST_ID = 'deployment-version-update'

export function DeploymentVersionWatcher({
  initialDeploymentId = null,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  minCheckIntervalMs = DEFAULT_MIN_CHECK_INTERVAL_MS,
  reloadPage,
}: {
  initialDeploymentId?: string | null
  pollIntervalMs?: number
  minCheckIntervalMs?: number
  reloadPage?: () => void
}) {
  const reloadRef = useRef(reloadPage)
  useEffect(() => {
    reloadRef.current = reloadPage
  }, [reloadPage])

  useEffect(() => {
    const bootId = readBootDeploymentId(document, initialDeploymentId)
    if (!bootId) return

    let disposed = false
    let inFlight = false
    let lastCheckAt = 0
    let detectedRemoteId: string | null = null
    let toastShownForId: string | null = null
    let activeController: AbortController | null = null

    const triggerReload = (targetId: string) => {
      markAutoReloadForDeployment(window.sessionStorage, targetId)
      const fn = reloadRef.current ?? (() => window.location.reload())
      fn()
    }

    const handleDetectedUpdate = (remoteId: string) => {
      if (disposed) return
      detectedRemoteId = remoteId

      if (
        !isUserBusyEditing(document) &&
        canAutoReloadForDeployment(window.sessionStorage, remoteId)
      ) {
        triggerReload(remoteId)
        return
      }

      if (toastShownForId !== remoteId) {
        toastShownForId = remoteId
        toast('Versi baru aplikasi tersedia', {
          id: UPDATE_TOAST_ID,
          duration: Number.POSITIVE_INFINITY,
          description:
            'Muat ulang setelah selesai mengetik untuk memakai pembaruan terbaru.',
          action: {
            label: 'Muat ulang',
            onClick: () => triggerReload(remoteId),
          },
        })
      }
    }

    const checkVersion = async (force = false) => {
      if (disposed) return
      if (!force && document.visibilityState === 'hidden') return

      if (detectedRemoteId) {
        handleDetectedUpdate(detectedRemoteId)
        return
      }

      const now = Date.now()
      if (!force && lastCheckAt > 0 && now - lastCheckAt < minCheckIntervalMs) {
        return
      }
      if (inFlight) return

      inFlight = true
      lastCheckAt = now
      const controller = new AbortController()
      activeController = controller

      try {
        const response = await fetch('/api/version', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        })
        if (!response.ok) return
        const payload: unknown = await response.json()
        const rawId =
          typeof payload === 'object' &&
          payload !== null &&
          'deploymentId' in payload
            ? payload.deploymentId
            : null
        const remoteId = normalizeDeploymentId(rawId)
        if (remoteId && remoteId !== bootId) {
          handleDetectedUpdate(remoteId)
        }
      } catch {
        // Offline or transient network hiccups are ignored quietly.
      } finally {
        if (activeController === controller) activeController = null
        inFlight = false
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkVersion(false)
      }
    }

    const onFocus = () => {
      void checkVersion(false)
    }

    const onWindowError = (event: ErrorEvent) => {
      const msg = event.error instanceof Error ? event.error.message : event.message
      if (isChunkLoadFailureMessage(msg)) {
        void checkVersion(true)
      }
    }

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason
      const msg =
        reason instanceof Error
          ? `${reason.name}: ${reason.message}`
          : typeof reason === 'string'
            ? reason
            : ''
      if (isChunkLoadFailureMessage(msg)) {
        void checkVersion(true)
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocus)
    window.addEventListener('error', onWindowError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)
    const intervalId = window.setInterval(() => {
      void checkVersion(false)
    }, pollIntervalMs)

    return () => {
      disposed = true
      activeController?.abort()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('error', onWindowError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
      window.clearInterval(intervalId)
    }
  }, [initialDeploymentId, minCheckIntervalMs, pollIntervalMs])

  return null
}
