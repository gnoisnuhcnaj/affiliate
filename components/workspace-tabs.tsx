'use client'

import { useState, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

/**
 * The Workspace's right pane (ADR-0028): three tabs.
 *
 * Overview is the default and deliberately EMPTY — its shape has not been
 * decided, and an empty tab that says so is more honest than a placeholder
 * someone might mistake for the design.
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
          floating inside it; `pr-[18px]` is then the smallest padding that keeps
          the content's own 24px from the edge (bar 6px + 18px = 24px). Drop
          either half and the padding goes asymmetric — measured 25/35 on the
          left panel when it was done the wrong way round. */}
      <TabsContent value="overview" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-[18px]">
        {value === 'overview' ? overview() : null}
      </TabsContent>
      <TabsContent value="auto-schedule" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-[18px]">
        {value === 'auto-schedule' ? autoSchedule() : null}
      </TabsContent>
      <TabsContent value="edit" className="mt-3 -mr-6 min-h-0 flex-1 overflow-y-auto pr-[18px]">
        {value === 'edit' ? edit() : null}
      </TabsContent>
    </Tabs>
  )
}

/** The Overview tab's body until its design lands (ADR-0030 records the delay). */
export function WorkspaceOverview() {
  return (
    <p className="text-sm text-muted-foreground">
      Ringkasan belum dirancang. Untuk sekarang, lihat status tiap platform di tab Auto Schedule.
    </p>
  )
}

/**
 * Tab state that survives switching Content. A plain `useState` in the panel
 * would reset whenever the selected Content changed and the subtree remounted.
 */
export function useWorkspaceTab(): [WorkspaceTab, (next: WorkspaceTab) => void] {
  const [tab, setTab] = useState<WorkspaceTab>('overview')
  return [tab, setTab]
}
