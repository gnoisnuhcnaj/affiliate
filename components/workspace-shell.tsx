'use client'

import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The Workspace shell (ADR-0028): three fixed-width panes that a thumbnail
 * morphs into.
 *
 * It is a PORTAL OVERLAY, not a replacement for the page, and that is the
 * decision the morph depends on: Motion's shared-layout animation needs the
 * gallery to still be mounted behind it, so the trigger thumbnail keeps its
 * `layoutId` and the expansion has somewhere to return to.
 *
 * Sizes are FIXED percentages, deliberately without a resize handle. ADR-0024
 * measured `react-resizable-panels` v4 on this repo and found `defaultSize`
 * ignored and `minSize` locking a panel dead; the left pane now holds one small
 * card per row, so there is nothing to drag for. The percentages are a starting
 * point to be MEASURED in a browser, not a guess to be trusted (ADR-0025).
 */

/**
 * Panel widths.
 *
 * The list keeps a percentage; the detail is `flex-1`, so it absorbs whatever
 * the centre pane does not use. The centre is sized to its CONTENT instead of a
 * share of the box — the card is 9:16 and its height comes from the pane, so a
 * percentage left large empty margins on a wide screen while the card stayed
 * the same size. Fixing it to the widest thing it can hold hands the slack to
 * the pane that can actually use it.
 *
 * `--workspace-centre` is the card's column: the slide strip (144px) + the gap
 * (32px) + the card, whose width follows from the pane height at 9:16.
 */
const PANES = { list: '18%' } as const

export interface WorkspaceShellProps {
  /** Left pane — the library list. */
  list: ReactNode
  /** Centre pane — the selected Content. */
  content: ReactNode
  /** Right pane — the tabbed detail. */
  detail: ReactNode
  /** Header controls rendered on the right of the back control. */
  headerActions?: ReactNode
  onClose: () => void
  /**
   * Shared-layout id that makes the CENTRE PANE the morphing element.
   *
   * The upstream examples morph the dialog box itself, which works when the box
   * is a modest card. This box is the whole viewport, so morphing it dragged
   * every pane along and, on close, shrank the entire Workspace into one
   * thumbnail. Handing the id to the pane instead makes the card the thing that
   * travels — the behaviour the reference component is built around.
   */
  morphLayoutId?: string
}

/**
 * The layout itself, with no portal and no motion — so a caller can render it
 * inline. `WorkspaceOverlay` is the morphing host built on top of this.
 */
export function WorkspacePanes({
  list,
  content,
  detail,
  headerActions,
  onClose,
  morphLayoutId,
}: WorkspaceShellProps) {
  return (
    <div
      // The centre pane's width, derived rather than guessed.
      //
      // The card is 9:16 and its HEIGHT is the pane's, so its width follows from
      // that height — then the strip (144px) and the gap (32px) sit to its left.
      // `100dvh` is the right proxy for the pane height: the Workspace spans the
      // viewport minus the sidebar, and its own header plus gutters are a fixed
      // ~114px (measured, not guessed).
      //
      // 200px is the strip (144) + the gap to the card (32) + the pane's own
      // padding (2x24), less the slack the card already has. The centre pane is
      // sized to hold exactly that and no more, so it stops leaving large empty
      // margins on a wide screen while the card stays the same size — the slack
      // goes to the detail pane, which can use it.
      style={
        {
          // The pane's height, measured in the browser at 1440x900: the
          // Workspace box is 64..876, so its height is the viewport minus 88px
          // of chrome (site header + workspace gutters). ONE variable, because
          // the centre pane's width and the strip's cap both derive from it —
          // two copies of this number is how they drifted 50px apart.
          '--workspace-pane-h': 'calc(100dvh - 88px)',
          '--workspace-centre': 'calc(200px + min(var(--workspace-pane-h), 853px) * 9 / 16)',
        } as React.CSSProperties
      }
      className="flex h-full min-h-0 flex-col gap-3"
    >
      <div className="flex items-center gap-2">
        {/* Icon-only back control. It lives in the Workspace header rather than
            the site header — it belongs to this surface, and the site header is
            shared by every page.

            No label and no Content code beside it: the code is already on the
            card's own overlay and on every row in the list, so repeating it here
            was a third copy of the same fact. The arrow keeps its accessible
            name, which is where a name is actually needed. */}
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Kembali ke galeri" title="Kembali ke galeri" className="shrink-0">
          <ArrowLeft aria-hidden="true" />
        </Button>
        <div className="ml-auto flex shrink-0 items-center gap-2">{headerActions}</div>
      </div>

      <div className="flex min-h-0 flex-1 gap-6">
        <section
          style={{ width: PANES.list }}
          className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-[20px] border p-6"
          aria-label="Daftar Content"
        >
          {list}
        </section>
        <motion.section
          layoutId={morphLayoutId}
          style={
            {
              width: 'var(--workspace-centre, 46%)',
              // The pane's CONTENT box — the pane's height less its own
              // padding — for the slide strip to cap itself at.
              //
              // Deliberately NOT `100%`: inside a flex column a percentage
              // height resolves against the PARENT's content box, not this
              // element's, and it came out 48px short with the strip visibly
              // shorter than the card.
              '--workspace-pane-content': 'calc(var(--workspace-pane-h) - 3rem)',
            } as React.CSSProperties
          }
          className="flex min-h-0 shrink-0 flex-col items-center justify-center overflow-hidden rounded-[20px] border p-6"
          aria-label="Content yang dipilih"
        >
          {content}
        </motion.section>
        {/* No width: `flex-1` takes everything the other two leave, so a wider
            window grows the pane that holds the editors rather than adding
            margin around a card that cannot get any bigger. */}
        <section
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] border p-6"
          aria-label="Rincian Content"
        >
          {detail}
        </section>
      </div>
    </div>
  )
}
