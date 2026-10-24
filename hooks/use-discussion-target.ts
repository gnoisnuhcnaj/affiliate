'use client'

import { useEffect, useRef } from 'react'
import { DISCUSSION_OPEN_EVENT } from '@/components/discussion-notifications'

export interface DiscussionTarget { submissionId: string; revisionId: string }
function target(value: unknown): DiscussionTarget | null {
  if (!value || typeof value !== 'object' || !('submissionId' in value) || !('revisionId' in value)) return null
  return typeof value.submissionId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value.submissionId) && typeof value.revisionId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value.revisionId) ? { submissionId: value.submissionId, revisionId: value.revisionId } : null
}
export function useDiscussionTarget(onOpen: (target: DiscussionTarget) => void) {
  const callback = useRef(onOpen)
  useEffect(() => { callback.current = onOpen }, [onOpen])
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const initial = target({ submissionId: params.get('discussion'), revisionId: params.get('revision') })
    if (initial) callback.current(initial)
    const receive = (event: Event) => { if (!(event instanceof CustomEvent)) return; const next = target(event.detail); if (next && window.dispatchEvent(new CustomEvent('creator-space-before-discussion-open', { detail: next, cancelable: true }))) callback.current(next) }
    window.addEventListener(DISCUSSION_OPEN_EVENT, receive)
    return () => window.removeEventListener(DISCUSSION_OPEN_EVENT, receive)
  }, [])
}
