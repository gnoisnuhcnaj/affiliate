'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronDown, MessageCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { DISCUSSION_OPEN_EVENT } from './discussion-notifications'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'

export const CREATOR_SPACE_UNREAD_SYNC_EVENT = 'creator-space-unread-sync'

export function notifyCreatorSpaceUnreadSync() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CREATOR_SPACE_UNREAD_SYNC_EVENT))
  }
}

export function getSubmissionUnreadCount(row: CreatorSpaceSubmissionView): number {
  return (
    row.unreadDiscussionCount ??
    (row.unreadDiscussionAuthors ?? []).reduce((sum, author) => sum + author.count, 0)
  )
}

export function useCreatorSpaceUnreadInbox(mode: 'staff' | 'creator', enabled: boolean) {
  const realtime = useCreatorSpaceEvents(mode)
  const [unreadRows, setUnreadRows] = useState<CreatorSpaceSubmissionView[]>([])
  const requestIdRef = useRef(0)

  const refresh = useCallback(async () => {
    if (!enabled) {
      setUnreadRows([])
      return
    }
    const version = ++requestIdRef.current
    const endpoint =
      mode === 'staff' ? '/api/creator-space/review' : '/api/creator-space/submissions'
    try {
      const all: CreatorSpaceSubmissionView[] = []
      for (let offset = 0; offset < 500; offset += 100) {
        const res = await fetch(`${endpoint}?offset=${offset}`)
        if (!res.ok) return
        const data: { submissions?: CreatorSpaceSubmissionView[] } = await res.json()
        const batch = Array.isArray(data.submissions) ? data.submissions : []
        all.push(...batch)
        if (batch.length < 100) break
      }
      if (version !== requestIdRef.current) return
      setUnreadRows(all.filter((item) => getSubmissionUnreadCount(item) > 0))
    } catch {
      /* Preserve last known unread list on transient network error */
    }
  }, [enabled, mode])

  useEffect(() => {
    void refresh()
    return () => {
      requestIdRef.current++
    }
  }, [refresh, realtime.update])

  useEffect(() => {
    if (!enabled) return
    const onSync = () => {
      void refresh()
    }
    window.addEventListener(CREATOR_SPACE_UNREAD_SYNC_EVENT, onSync)
    return () => window.removeEventListener(CREATOR_SPACE_UNREAD_SYNC_EVENT, onSync)
  }, [enabled, refresh])

  const totalUnreadCount = unreadRows.reduce(
    (sum, item) => sum + getSubmissionUnreadCount(item),
    0,
  )

  return { unreadRows, totalUnreadCount, refresh }
}

export function CreatorSpaceSidebarUnreadSection({
  mode,
  unreadRows,
  totalUnreadCount,
  expanded,
  onToggleExpanded,
  onNavigate,
}: {
  mode: 'staff' | 'creator'
  unreadRows: CreatorSpaceSubmissionView[]
  totalUnreadCount: number
  expanded: boolean
  onToggleExpanded: () => void
  onNavigate?: () => void
}) {
  const router = useRouter()
  const pathname = usePathname()

  const handleOpenUnread = (row: CreatorSpaceSubmissionView) => {
    onNavigate?.()
    const revisionId =
      row.firstUnreadRevisionId ??
      row.unreadDiscussionAuthors?.[0]?.firstUnreadRevisionId ??
      ''
    if (pathname === '/creator-space') {
      if (revisionId) {
        window.dispatchEvent(
          new CustomEvent(DISCUSSION_OPEN_EVENT, {
            detail: { submissionId: row.id, revisionId },
          }),
        )
      } else {
        window.dispatchEvent(
          new CustomEvent('creator-space-open-submission-discussion', {
            detail: { submissionId: row.id },
          }),
        )
      }
      return
    }
    const query = revisionId
      ? `?discussion=${encodeURIComponent(row.id)}&revision=${encodeURIComponent(revisionId)}`
      : `?discussion=${encodeURIComponent(row.id)}`
    router.push(`/creator-space${query}`)
  }

  return (
    <div className="group-data-[collapsible=icon]:hidden">
      {expanded && unreadRows.length > 0 && (
        <div className="mt-0.5 flex flex-col gap-0.5 px-1.5 pb-1.5">
          {unreadRows.map((row) => {
            const count = getSubmissionUnreadCount(row)
            return (
              <button
                key={row.id}
                type="button"
                aria-label={`Buka diskusi ${row.submissionCode} (${count} pesan belum dibaca)`}
                onClick={() => handleOpenUnread(row)}
                className="group/unread flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] leading-tight font-semibold text-sidebar-foreground">
                    {row.submissionCode}
                  </p>
                  {mode === 'staff' && (
                    <p className="mt-0.5 truncate text-[10.5px] leading-tight text-sidebar-foreground/60">
                      {row.creatorName}
                    </p>
                  )}
                </div>

                <span className="relative flex size-7 shrink-0 items-center justify-center text-sidebar-foreground/60 transition-colors group-hover/unread:text-sidebar-foreground">
                  <MessageCircle className="size-[16.5px] shrink-0 stroke-[1.85]" />
                  <span className="absolute top-0 right-0 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-rose-500 px-1 text-[8.5px] leading-none font-bold text-white ring-[1.5px] ring-sidebar">
                    {count}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {unreadRows.length > 0 && (
        <button
          type="button"
          aria-label={expanded ? 'Sembunyikan pesan belum dibaca' : 'Tampilkan pesan belum dibaca'}
          onClick={onToggleExpanded}
          className={cn(
            'sr-only',
            !expanded &&
              'not-sr-only mx-2 mb-1.5 flex w-[calc(100%-1rem)] items-center justify-between rounded-lg px-2 py-1 text-[11px] font-medium text-sidebar-foreground/65 hover:bg-sidebar-accent',
          )}
        >
          <span>{totalUnreadCount} pesan belum dibaca</span>
          <ChevronDown className="size-3.5" />
        </button>
      )}
    </div>
  )
}
