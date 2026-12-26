'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import { ContentGrid, type ContentItem } from './content-grid'
import { Workspace } from './workspace'
import type { WorkspaceTab } from './workspace-tabs'
import type { WorkspaceRow } from '@/lib/workspace-rows'
import type { WorkspaceRowView } from '@/lib/workspace-server'
import type { SourceUpload } from './auto-schedule-types'

/**
 * The Content page's gallery, plus the Workspace it opens into (ADR-0028).
 *
 * This is where the two halves meet: `ContentGrid` owns the cards and their
 * morph triggers, and this component decides what each morph OPENS — the
 * three-pane Workspace, rendered inside the clicked card's dialog so Motion has
 * a trigger on both ends of the animation.
 *
 * Selection lives in `?item=`, and it is CLEARED on close: the deep link is
 * worth keeping (it makes "look at this Content" sendable), but a session that
 * returned to the gallery should start clean rather than reopening what was
 * last looked at.
 */
export interface OpenContentRequest {
  contentId: string
  nonce: number
  /** Workspace tab to land on; Auto Schedule when omitted. */
  tab?: WorkspaceTab
}

export function ContentAlbumView({
  photos,
  autoOpenItemId,
  openRequest,
  onOpenRequestConsumed,
  onWorkspaceClose,
  workspace,
  canEdit,
  canManage = false,
}: {
  photos: ContentItem[]
  /** Deep-linked item id passed straight through to the grid. */
  autoOpenItemId?: string | null
  /** External request (e.g. failure toast) to open or switch Workspace selection. */
  openRequest?: OpenContentRequest | null
  onOpenRequestConsumed?: (nonce: number) => void
  onWorkspaceClose?: () => void
  /** The Workspace payload, built by the page so every pane paints complete. */
  workspace: {
    contents: WorkspaceRow[]
    rows: WorkspaceRowView[]
    sourceUploads: Record<string, SourceUpload>
  }
  canEdit: boolean
  canManage?: boolean
}) {
  const [hostItemId, setHostItemId] = useState<string | null>(
    () => openRequest?.contentId ?? autoOpenItemId ?? null,
  )
  const [selectedRequest, setSelectedRequest] = useState<OpenContentRequest | null>(
    () => openRequest ?? null,
  )
  const handledNonceRef = useRef(0)

  const open = useCallback((contentId: string) => {
    setHostItemId((current) => current ?? contentId)
    // replaceState, not router.replace: /content is force-dynamic and reads
    // searchParams, so router.replace triggers a full SSR reload on every item
    // switch even though Workspace already owns selection client-side. Next.js
    // 16 syncs window.history.replaceState back to useSearchParams().
    if (typeof window === 'undefined') return
    const next = new URLSearchParams(window.location.search)
    next.set('item', contentId)
    const nextUrl = `/content?${next.toString()}`
    window.history.replaceState(null, '', nextUrl)
  }, [])

  const close = useCallback(() => {
    setHostItemId(null)
    setSelectedRequest(null)
    if (typeof window === 'undefined') return
    const next = new URLSearchParams(window.location.search)
    next.delete('item')
    const qs = next.toString()
    const nextUrl = qs ? `/content?${qs}` : '/content'
    window.history.replaceState(null, '', nextUrl)
    onWorkspaceClose?.()
  }, [onWorkspaceClose])

  useEffect(() => {
    if (!openRequest || openRequest.nonce === handledNonceRef.current) return
    handledNonceRef.current = openRequest.nonce
    setSelectedRequest(openRequest)
    open(openRequest.contentId)
    onOpenRequestConsumed?.(openRequest.nonce)
  }, [openRequest, open, onOpenRequestConsumed])

  return (
    <InView
      viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
      variants={{
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
      }}
    >
      <motion.div variants={{ hidden: { opacity: 0, y: 8 }, visible: { opacity: 1, y: 0 } }}>
        <ContentGrid
          initialPhotos={photos}
          autoOpenItemId={autoOpenItemId}
          openItemId={hostItemId}
          onSelectItem={open}
          // The returned function receives the shared-layout id: the Workspace
          // hands it to its CENTRE PANE, so the card morphs out of the
          // thumbnail instead of the whole viewport doing so. Named, not an
          // anonymous arrow — an arrow returning JSX reads as a component to
          // the lint rule, and an unnamed one is an error.
          renderWorkspace={(item) => function workspaceFor(morphLayoutId: string) {
            return (
              <Workspace
                initialContentId={selectedRequest?.contentId ?? item.id}
                requestedContent={selectedRequest}
                initialRows={workspace.contents}
                initialRowViews={workspace.rows}
                initialSourceUploads={workspace.sourceUploads}
                canEdit={canEdit}
                canManage={canManage}
                onClose={close}
                onContentChange={open}
                morphLayoutId={morphLayoutId}
              />
            )
          }}
        />
      </motion.div>
    </InView>
  )
}
