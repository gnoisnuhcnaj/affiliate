'use client'

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/hooks/use-current-user'
import { useNotificationSound } from '@/hooks/use-notification-sound'
import { AUTO_SCHEDULE_FAILURE_ALERTS_API } from '@/lib/api-paths'
import { encodedMediaKey } from '@/lib/media-object-key'
import {
  diffUnseenFailureAlerts,
  type UploadFailureAlertItem,
  type UploadFailureAlertsPayload,
} from '@/lib/mobile-upload-alert-types'
import { hasPagePermission } from '@/lib/pages'
import { logoInvertsOnDark, platformLogo } from '@/lib/platform-logo'
import { cn } from '@/lib/utils'

export const MOBILE_FAILURE_OPEN_EVENT = 'livou-open-failed-content'
export const MOBILE_FAILURE_SYNC_EVENT = 'livou-sync-upload-failures'

export interface UploadFailureAlertsSnapshot {
  loaded: boolean
  totalCount: number
  contentIds: string[]
  items: UploadFailureAlertItem[]
}

const EMPTY_SNAPSHOT: UploadFailureAlertsSnapshot = {
  loaded: false,
  totalCount: 0,
  contentIds: [],
  items: [],
}

let currentSnapshot: UploadFailureAlertsSnapshot = EMPTY_SNAPSHOT
const snapshotListeners = new Set<() => void>()

function publishSnapshot(next: UploadFailureAlertsSnapshot) {
  currentSnapshot = next
  snapshotListeners.forEach((listener) => listener())
}

function subscribeSnapshot(listener: () => void) {
  snapshotListeners.add(listener)
  return () => {
    snapshotListeners.delete(listener)
  }
}

/** Read live upload failure counts & content IDs pushed by `MobileUploadFailureNotifications`. */
export function useUploadFailureAlerts(): UploadFailureAlertsSnapshot {
  return useSyncExternalStore(
    subscribeSnapshot,
    () => currentSnapshot,
    () => EMPTY_SNAPSHOT,
  )
}

/** Test-only helper to reset the module-level store between isolated DOM renders. */
export function resetUploadFailureAlertsStoreForTests() {
  publishSnapshot(EMPTY_SNAPSHOT)
}

export function UploadFailureToast({
  item,
  onOpen,
  onClose,
}: {
  item: UploadFailureAlertItem
  onOpen: () => void
  onClose: () => void
}) {
  const logo = platformLogo(item.platform)
  const isUnknown = item.status === 'unknown'
  const deviceLabel = item.deviceName
    ? `${item.deviceName}${item.deviceSlotNumber ? ` · Slot ${item.deviceSlotNumber}/2` : ''}`
    : null

  return (
    <div className="flex w-[368px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-md border border-destructive/40 bg-popover p-4 text-popover-foreground shadow-lg">
      <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-destructive/40 bg-destructive/10 p-1.5">
        {logo ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={logo}
            alt={item.platform}
            className={cn(
              'size-full object-contain',
              logoInvertsOnDark(item.platform) && 'dark:invert',
            )}
          />
        ) : (
          <TriangleAlertIcon className="size-4 text-destructive" aria-hidden="true" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Badge variant={isUnknown ? 'warning-light' : 'destructive-light'} size="xs">
              {isUnknown ? 'Perlu Cek HP' : 'Gagal Upload'}
            </Badge>
            <span className="truncate text-xs font-semibold capitalize">{item.platform}</span>
          </div>
          <span className="text-xs text-muted-foreground">Baru saja</span>
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {item.contentCode ?? 'Konten'} · @{item.accountUsername}
          {deviceLabel ? ` · ${deviceLabel}` : ''}
        </p>
        <p className="line-clamp-3 break-words text-sm text-foreground">{item.failureMessage}</p>
        {item.failureScreenshotKey && (
          <div className="pt-0.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/mobile-upload/screenshots/${encodedMediaKey(item.failureScreenshotKey)}`}
              alt="Screenshot layar HP terakhir"
              className="h-24 w-auto max-w-full rounded border border-border object-cover"
            />
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-2">
          <Button type="button" size="xs" variant="outline" onClick={onClose}>
            Tutup
          </Button>
          <Button type="button" size="xs" onClick={onOpen}>
            Buka Konten
          </Button>
        </div>
      </div>
    </div>
  )
}

function MobileUploadFailurePoller() {
  const router = useRouter()
  const playSound = useNotificationSound()
  const seenKeysRef = useRef<Set<string>>(new Set())
  const baselineLoadedRef = useRef(false)
  const inFlightRef = useRef(false)
  const activeToastsRef = useRef<Set<string | number>>(new Set())

  const openContent = useCallback(
    (contentId: string) => {
      if (typeof window !== 'undefined' && window.location.pathname === '/content') {
        window.dispatchEvent(
          new CustomEvent(MOBILE_FAILURE_OPEN_EVENT, { detail: { contentId } }),
        )
        return
      }
      router.push(`/content?item=${encodeURIComponent(contentId)}`)
    },
    [router],
  )

  const notifyFailure = useCallback(
    (item: UploadFailureAlertItem) => {
      const id = toast.custom(
        (toastId) => (
          <UploadFailureToast
            item={item}
            onClose={() => toast.dismiss(toastId)}
            onOpen={() => {
              toast.dismiss(toastId)
              openContent(item.contentId)
            }}
          />
        ),
        {
          id: `mobile-upload-failure:${item.alertKey}`,
          position: 'top-right',
          duration: 10_000,
          onDismiss: (entry) => {
            activeToastsRef.current.delete(entry.id)
          },
          onAutoClose: (entry) => {
            activeToastsRef.current.delete(entry.id)
          },
        },
      )
      activeToastsRef.current.add(id)
      playSound()
    },
    [openContent, playSound],
  )

  useEffect(() => {
    let cancelled = false

    const poll = async () => {
      if (cancelled || inFlightRef.current) return
      if (typeof document !== 'undefined' && document.hidden) return
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      inFlightRef.current = true
      try {
        const response = await fetch(AUTO_SCHEDULE_FAILURE_ALERTS_API, { cache: 'no-store' })
        if (!response.ok || cancelled) return
        const payload = (await response.json()) as UploadFailureAlertsPayload
        if (cancelled || !Array.isArray(payload.items)) return

        const isBaseline = !baselineLoadedRef.current
        const diff = diffUnseenFailureAlerts(seenKeysRef.current, payload.items, isBaseline)
        seenKeysRef.current = diff.nextSeen
        baselineLoadedRef.current = true

        publishSnapshot({
          loaded: true,
          totalCount: payload.totalCount,
          contentIds: payload.contentIds,
          items: payload.items,
        })

        for (const alert of diff.toNotify) {
          notifyFailure(alert)
        }
        if (!isBaseline && diff.changed && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(MOBILE_FAILURE_SYNC_EVENT))
        }
      } catch {
        // Keep last known snapshot on transient network hiccups.
      } finally {
        inFlightRef.current = false
      }
    }

    void poll()
    const timer = window.setInterval(() => {
      void poll()
    }, 15_000)
    const onFocusOrVisible = () => {
      if (!document.hidden) void poll()
    }
    window.addEventListener('focus', onFocusOrVisible)
    window.addEventListener('online', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)

    const toastIds = activeToastsRef.current
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocusOrVisible)
      window.removeEventListener('online', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
      toastIds.forEach((id) => toast.dismiss(id))
      toastIds.clear()
    }
  }, [notifyFailure])

  return null
}

/** Dashboard-wide real-time upload failure alerts for human staff with `/content` view permission. */
export function MobileUploadFailureNotifications() {
  const { user } = useCurrentUser()
  if (!user || user.type !== 'human' || !hasPagePermission(user, '/content', 'view')) {
    return null
  }
  return <MobileUploadFailurePoller key={user.id} />
}
