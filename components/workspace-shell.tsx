'use client'

import type { ReactNode } from 'react'
import { motion, type Transition } from 'motion/react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EASE_OUT } from '@/components/motion-provider'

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
 * 15% is the operator's call, twice narrowed from 18%: the card and its strip do
 * not need the width, and the detail pane — where the caption and draft are
 * actually written — does.
 *
 * The floor is NOT the chip row (four 14px icons plus gaps need ~96px, which
 * holds down to ~11%). It is the card's bottom line: ID Content and the method
 * badge share one row, and the badge never shrinks. Measured, the widest badge
 * is "Re-edit Asset" at 74px, plus the code (41px), the gap (8px) and the
 * overlay's padding (32px) — 155px of thumbnail. 14% gives 148px and clipped
 * 001-S to "00…"; 15% gives 162px and holds. Re-measure before going lower.
 *
 * `--workspace-centre` is the card's column: the slide strip (144px) + the gap
 * (32px) + the card, whose width follows from the pane height at 9:16.
 */
const PANES = { list: '15%' } as const

/**
 * Fade for the chrome that does NOT morph: the white scrim, the left list pane
 * and the right detail pane.
 *
 * These used to be opaque and static, so the whole transition happened on a
 * blank white sheet: the centre pane shrank toward a thumbnail nobody could
 * see, and the gallery popped back the instant the shell unmounted. Fading them
 * lets the gallery stay visible underneath, which is what makes the card read
 * as coming OUT of its thumbnail (the preview morph has always worked this way
 * — its shell is transparent).
 *
 * Faster than the morph spring on purpose: the chrome is scenery, and holding
 * it any longer would leave the panes half-visible over the shrinking card.
 *
 * TIMING and CURVE are two separate decisions here. The TIMING (0.22s, faster
 * than the morph spring) is settled and unchanged — do not touch it while
 * adjusting the curve, and do not tune the curve to chase the timing. The
 * CURVE is the shared catalog ease-out (`EASE_OUT`), the same cubic-bezier as
 * `--ease-out-strong` in globals.css: Motion's `'easeOut'` string resolves to
 * `cubic-bezier(0, 0, 0.58, 1)`, which covers only 16% of its distance in the
 * first 10% of its time (against 40% for the catalog curve) and reads as
 * hesitant — the panes start drifting before they have committed to arriving.
 */
const CHROME_FADE: Transition = { duration: 0.22, ease: EASE_OUT }

/** Shared frame classes for the two side panes, so their fade stays in lockstep. */
const SIDE_PANE_BASE =
  'min-h-0 flex-col rounded-[20px] border bg-background p-6'

export interface WorkspaceShellProps {
  /** Left pane — the library list. */
  list: ReactNode
  /** Centre pane — the selected Content, which is also the morphing element. */
  content: ReactNode
  /** Right pane — the tabbed detail. */
  detail: ReactNode
  /** Header controls rendered on the right of the back control. */
  headerActions?: ReactNode
  onClose: () => void
  /**
   * True while the Workspace is on its way out.
   *
   * Drives the chrome fade. It is read from the dialog's own open state by the
   * caller, so EVERY close path gets it — the back control, Escape and an
   * outside click all flip that one boolean.
   */
  closing?: boolean
}

/**
 * The layout itself, with no portal — so a caller can render it inline.
 *
 * The chrome — the white sheet, the three pane frames, the header — is SCENERY:
 * it fades in behind the card as the card flies out of its thumbnail, and fades
 * out again as the card flies back, so the gallery stays visible through both
 * ends of the transition. That is what makes the morph read as a photo leaving
 * and returning to its thumbnail; with an opaque sheet in the way, the card
 * travelled across a blank white page and the gallery popped back the instant
 * the shell unmounted.
 *
 * Every chrome element is a SIBLING of the card, never its container. Opacity on
 * an ancestor multiplies into every descendant, so a fading wrapper would drag
 * the card down with it — a child can never be more opaque than its parent.
 *
 * The CARD itself (strip + 9:16 frame) is rendered by the caller through
 * `content`, which carries the shared-layout id. It is not in this file because
 * only the card's own component knows which box is exactly the card's: the
 * morph lands wherever its box is, and a box even 100px wider than the photo
 * leaves the card visibly short of the thumbnail it came from.
 */
export function WorkspacePanes({
  list,
  content,
  detail,
  headerActions,
  onClose,
  closing = false,
}: WorkspaceShellProps) {
  const chrome = {
    initial: { opacity: 0 },
    animate: { opacity: closing ? 0 : 1 },
    transition: CHROME_FADE,
  } as const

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
          '--workspace-list': PANES.list,
          '--workspace-pane-h': 'calc(100dvh - 88px)',
          '--workspace-centre': 'calc(200px + min(var(--workspace-pane-h), 853px) * 9 / 16)',
        } as React.CSSProperties
      }
      // The gutter lives HERE rather than on the dialog box, so the sheet below
      // can cover the whole surface including the gutter. Padding on the dialog
      // box would leave a ring of gallery showing through at rest.
      className="relative flex h-full min-h-0 flex-col gap-3 p-4 lg:p-6"
    >
      {/* The sheet the panes sit on — the surface that used to be the dialog's
          own background, now its own fading layer. */}
      <motion.div {...chrome} aria-hidden="true" className="absolute inset-0 bg-background" />

      <motion.div {...chrome} className="relative flex items-center gap-2">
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
      </motion.div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto xl:flex-row xl:gap-6 xl:overflow-hidden">
        <motion.section
          {...chrome}
          className={`relative hidden shrink-0 overflow-hidden xl:flex xl:w-(--workspace-list) ${SIDE_PANE_BASE}`}
          aria-label="Daftar Content"
        >
          {list}
        </motion.section>
        {/* The centre pane draws NOTHING itself — no background, no border. What
            the user reads as "the pane" is the chrome layer below it, a sibling
            of the card so it can fade while the card stays solid. */}
        <section
          style={
            {
              // The pane's CONTENT box — the pane's height less its own
              // padding — for the slide strip to cap itself at.
              //
              // Deliberately NOT `100%`: inside a flex column a percentage
              // height resolves against the PARENT's content box, not this
              // element's, and it came out 48px short with the strip visibly
              // shorter than the card.
              '--workspace-pane-content':
                'calc(var(--workspace-centre-h) - var(--workspace-centre-pad))',
            } as React.CSSProperties
          }
          className="relative flex h-[min(52dvh,420px)] w-full min-h-0 shrink-0 flex-col items-center justify-center p-4 [--workspace-centre-h:min(52dvh,420px)] [--workspace-centre-pad:2rem] sm:h-[min(56dvh,500px)] sm:p-6 sm:[--workspace-centre-h:min(56dvh,500px)] sm:[--workspace-centre-pad:3rem] xl:h-auto xl:w-(--workspace-centre) xl:p-6 xl:[--workspace-centre-h:var(--workspace-pane-h)] xl:[--workspace-centre-pad:3rem]"
          aria-label="Content yang dipilih"
        >
          <motion.div
            {...chrome}
            aria-hidden="true"
            className="absolute inset-0 rounded-[20px] border bg-background"
          />
          <div className="relative flex h-full w-full min-w-0 items-center justify-center overflow-x-auto xl:overflow-visible">
            {content}
          </div>
        </section>
        {/* No width on desktop: `flex-1` takes everything the other two leave,
            so a wider window grows the pane that holds the editors rather than
            adding margin around a card that cannot get any bigger. Below `xl`,
            stack naturally at full width so Rincian Content stays reachable. */}
        <motion.section
          {...chrome}
          className={`relative flex w-full min-w-0 shrink-0 overflow-x-hidden xl:w-auto xl:flex-1 xl:shrink xl:overflow-hidden ${SIDE_PANE_BASE}`}
          aria-label="Rincian Content"
        >
          {detail}
        </motion.section>
      </div>
    </div>
  )
}
