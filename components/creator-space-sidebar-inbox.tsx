'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { MessageCircle } from 'lucide-react'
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
  expanded,
  onNavigate,
}: {
  mode: 'staff' | 'creator'
  unreadRows: CreatorSpaceSubmissionView[]
  totalUnreadCount?: number
  expanded: boolean
  onToggleExpanded?: () => void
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

  if (!expanded || unreadRows.length === 0) return null

  return (
    <div className="group-data-[collapsible=icon]:hidden">
      <div className="mx-3 mb-2.5 flex flex-col divide-y divide-slate-900/[0.07] overflow-hidden rounded-2xl border border-slate-900/[0.075] bg-slate-900/[0.03] dark:divide-white/[0.075] dark:border-white/[0.075] dark:bg-white/[0.03]">
        {unreadRows.map((row) => {
          const count = getSubmissionUnreadCount(row)
          return (
            <button
              key={row.id}
              type="button"
              aria-label={`Buka diskusi ${row.submissionCode} (${count} pesan belum dibaca)`}
              onClick={() => handleOpenUnread(row)}
              className="group/unread flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-slate-900/[0.04] active:scale-[0.99] dark:hover:bg-white/[0.04]"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] leading-tight font-semibold text-zinc-900 dark:text-zinc-50">
                  {row.submissionCode}
                </p>
                {mode === 'staff' && (
                  <p className="mt-0.5 truncate text-[11px] leading-tight text-slate-500 dark:text-[#8e929f]">
                    {row.creatorName}
                  </p>
                )}
              </div>

              <span className="relative flex size-6 shrink-0 items-center justify-center text-slate-500 transition-colors group-hover/unread:text-zinc-900 dark:text-[#8e929f] dark:group-hover/unread:text-zinc-50">
                <MessageCircle className="size-4 shrink-0 stroke-[1.85]" />
                <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[8.5px] leading-none font-bold text-white">
                  {count}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
