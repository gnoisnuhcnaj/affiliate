'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useNotificationSound } from '@/hooks/use-notification-sound'
import { useCreatorSpaceEvents } from '@/hooks/use-creator-space-events'
import { useCurrentUser } from '@/hooks/use-current-user'
import { canAccessPage } from '@/lib/pages'
import type { DiscussionNotification } from '@/lib/creator-space-types'

export const DISCUSSION_OPEN_EVENT = 'creator-space-open-discussion'
export function DiscussionToast({ message, onOpen, onClose }: { message: DiscussionNotification; onOpen: () => void; onClose: () => void }) {
  return <div className="flex w-[356px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-lg"><Avatar className="size-9 shrink-0"><AvatarFallback>{message.authorName.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</AvatarFallback></Avatar><div className="flex min-w-0 flex-1 flex-col gap-1"><div className="flex flex-wrap items-center justify-between gap-1"><p className="text-sm font-semibold">{message.authorName}</p><span className="text-xs text-muted-foreground">Baru saja</span></div><p className="text-xs text-muted-foreground">{message.submissionCode} · Versi {message.sequence}</p><p className="line-clamp-3 break-words text-sm text-muted-foreground">{message.body}</p><div className="mt-2 flex flex-wrap gap-2"><Button size="xs" variant="outline" onClick={onClose}>Tutup</Button><Button size="xs" onClick={onOpen}>Buka diskusi</Button></div></div></div>
}
export function DiscussionNotifications({ mode }: { mode: 'staff' | 'creator' }) {
  const router = useRouter()
  const playSound = useNotificationSound()
  const activeToasts = useRef(new Set<string | number>())
  const onMessage = useCallback((message: DiscussionNotification) => {
    const id = toast.custom(toastId => <DiscussionToast message={message} onClose={() => toast.dismiss(toastId)} onOpen={() => {
      toast.dismiss(toastId)
      if (window.location.pathname === '/creator-space') window.dispatchEvent(new CustomEvent(DISCUSSION_OPEN_EVENT, { detail: message }))
      else router.push(`/creator-space?discussion=${encodeURIComponent(message.submissionId)}&revision=${encodeURIComponent(message.revisionId)}`)
    }} />, { id: `discussion:${mode}:${message.messageId}`, position: 'top-right', duration: 8000, onDismiss: item => { activeToasts.current.delete(item.id) }, onAutoClose: item => { activeToasts.current.delete(item.id) } })
    activeToasts.current.add(id)
    playSound()
  }, [mode, router, playSound])
  const realtime = useCreatorSpaceEvents(mode, onMessage)
  useEffect(() => { if (realtime.connection === 'denied') { activeToasts.current.forEach(id => toast.dismiss(id)); activeToasts.current.clear() } }, [realtime.connection])
  useEffect(() => { const ids = activeToasts.current; return () => { ids.forEach(id => toast.dismiss(id)); ids.clear() } }, [])
  return null
}
export function StaffDiscussionNotifications() {
  const { user } = useCurrentUser()
  if (!user || user.type !== 'human' || !['admin', 'editor'].includes(user.role) || !canAccessPage(user.allowedPages, user.role, '/creator-space')) return null
  return <DiscussionNotifications key={user.id} mode="staff" />
}
