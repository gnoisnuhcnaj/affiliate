'use client'

import { useState, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

/**
 * The Workspace's right pane (ADR-0028): three tabs.
 *
 * Overview is the default and deliberately a placeholder — its shape has not
 * been decided, and a tab that says "coming soon" is more honest than a
 * skeleton someone might mistake for the design.
 *
 * The chosen tab is owned by the caller, not held here, because it must survive
 * switching Contents: editing the PIC of five Contents in a row should not cost
 * a tab click each time.
 *
 * The tab bodies arrive as FUNCTIONS, not elements. That is load-bearing: a
 * Radix `TabsContent` keeps only the active panel mounted, so a body passed as
 * an already-built element would still be constructed for the two hidden tabs
 * on every render — and, worse, the visible one would render the element built
 * for whichever tab the caller evaluated first. A function is called only for
 * the panel that is actually shown.
 */

export const WORKSPACE_TABS = ['overview', 'auto-schedule', 'edit'] as const
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number]

export function WorkspaceTabs({
  value,
  onValueChange,
  overview,
  autoSchedule,
  edit,
}: {
  value: WorkspaceTab
  onValueChange: (next: WorkspaceTab) => void
  overview: () => ReactNode
  autoSchedule: () => ReactNode
  edit: () => ReactNode
}) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => onValueChange(next as WorkspaceTab)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TabsList className="grid w-full shrink-0 grid-cols-3">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="auto-schedule">Auto Schedule</TabsTrigger>
        <TabsTrigger value="edit">Edit</TabsTrigger>
      </TabsList>

      {/* `min-h-0` + `overflow-y-auto` per tab: the pane scrolls its own content
          rather than the page, so the three panes stay put.

          The scrollbar treatment is the same as the left panel's, for the same
          two reasons. `-mr-6` pulls the scroller out by the pane's whole right
          padding so the bar's right edge lands ON the pane's border instead of
          floating inside it; `pr-4` is then the smallest padding that keeps
          the content's own 24px from the edge (bar 8px + 16px = 24px). Drop
          either half and the padding goes asymmetric — measured 25/35 on the
          left panel when it was done the wrong way round. */}
      <TabsContent value="overview" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-4">
        {value === 'overview' ? overview() : null}
      </TabsContent>
      <TabsContent value="auto-schedule" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-4">
        {value === 'auto-schedule' ? autoSchedule() : null}
      </TabsContent>
      <TabsContent value="edit" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-4">
        {value === 'edit' ? edit() : null}
      </TabsContent>
    </Tabs>
  )
}

/**
 * The Overview tab's body until its design lands (ADR-0030 records the delay).
 *
 * Deliberately bare (2026-10-03). The line that used to point readers at the
 * Auto Schedule tab — "lihat status tiap platform di tab Auto Schedule" — was a
 * suggestion the pane had no room to honour: tab bodies are lazily built, and
 * switching tabs to check it costs the reader a click to learn what this empty
 * pane already says about itself. Saying it and stopping there leaves the
 * pointer to `/auto-comment` (still a real page) without pretending the tab is
 * finished.
 */
export function WorkspaceOverview() {
  return <p className="text-sm text-muted-foreground">Segera hadir.</p>
}

/**
 * Tab state that survives switching Content. A plain `useState` in the panel
 * would reset whenever the selected Content changed and the subtree remounted.
 */
export function useWorkspaceTab(): [WorkspaceTab, (next: WorkspaceTab) => void] {
  const [tab, setTab] = useState<WorkspaceTab>('overview')
  return [tab, setTab]
}
