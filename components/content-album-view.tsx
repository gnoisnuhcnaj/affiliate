'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import { MOBILE_FAILURE_OPEN_EVENT } from './mobile-upload-failure-notifications'
import { ContentGrid, type ContentItem } from './content-grid'
import { Workspace } from './workspace'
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
export function ContentAlbumView({
  photos,
  autoOpenItemId,
  workspace,
  canEdit,
  canManage = false,
}: {
  photos: ContentItem[]
  /** Deep-linked item id passed straight through to the grid. */
  autoOpenItemId?: string | null
  /** The Workspace payload, built by the page so every pane paints complete. */
  workspace: {
    contents: WorkspaceRow[]
    rows: WorkspaceRowView[]
    sourceUploads: Record<string, SourceUpload>
  }
  canEdit: boolean
  canManage?: boolean
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  /**
   * The card that HOSTS the open dialog. Fixed when the Workspace opens, and
   * deliberately NOT the same thing as the selected Content.
   *
   * They have to be separate because the morph lives inside the clicked card:
   * if the host followed the selection, picking another Content in the left
   * pane would unmount this Workspace and mount a different one — losing the
   * open tab, the list scroll, and the "instant switch" the design calls for.
   * The host stays put; the selection moves inside it.
   */
  const [hostItemId, setHostItemId] = useState<string | null>(autoOpenItemId ?? null)

  const open = useCallback((contentId: string) => {
    setHostItemId((current) => current ?? contentId)
    // replace, not push: picking through the list should not build a history
    // of every Content that was glanced at.
    const next = new URLSearchParams(searchParams.toString())
    next.set('item', contentId)
    router.replace(`/content?${next.toString()}`, { scroll: false })
  }, [router, searchParams])

  const close = useCallback(() => {
    setHostItemId(null)
    const next = new URLSearchParams(searchParams.toString())
    next.delete('item')
    const qs = next.toString()
    router.replace(qs ? `/content?${qs}` : '/content', { scroll: false })
  }, [router, searchParams])

  useEffect(() => {
    const onOpenFailed = (event: Event) => {
      const detail = (event as CustomEvent<{ contentId?: string }>).detail
      if (detail?.contentId) open(detail.contentId)
    }
    window.addEventListener(MOBILE_FAILURE_OPEN_EVENT, onOpenFailed)
    return () => window.removeEventListener(MOBILE_FAILURE_OPEN_EVENT, onOpenFailed)
  }, [open])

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
                initialContentId={autoOpenItemId ?? item.id}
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
