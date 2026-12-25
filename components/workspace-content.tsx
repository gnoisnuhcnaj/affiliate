'use client'

import { AnimatePresence, motion } from 'motion/react'
import { mediaKindFor, mediaProxyUrl } from '@/lib/photos'
import { EASE_OUT } from '@/components/motion-provider'
import { ContentCarouselBody, type ContentForCarousel } from './content-carousel-modal'

/**
 * The Workspace's centre pane (ADR-0028): ONE Content, and no way to leave it.
 *
 * The lock is the single-element array, not a flag. In the Content page's old
 * preview the carousel was handed the whole library and the arrows/swipe moved
 * between CONTENTS; here there is exactly one element, so embla has nowhere to
 * page to and the pane cannot disagree with the list about what is selected.
 *
 * `hideNavigation` then removes the controls that would page it anyway, and the
 * slide strip stays as the only navigation inside this Content.
 *
 * ## The morph
 *
 * The card's own box below is what flies out of the clicked thumbnail and back
 * into it — the same box the preview morph animates, which is why both read as
 * "the photo grew out of the thumbnail".
 *
 * The id deliberately does NOT go on the pane. The pane is a bordered, padded,
 * background-painted frame, and morphing THAT dragged a white panel across the
 * gallery: the panel reached full opacity while still at 75% scale, so the first
 * thing the eye caught was a white rectangle materialising rather than a photo
 * growing. This box paints nothing, so the only thing travelling is the photo.
 *
 * The box is sized to the CARD (the pane's height at 9:16), not to the pane or
 * the row it sits in. Motion lands the flight on the box's own edges, so a box
 * wider than the card — one that also covered the strip's column, say — would
 * put the photo down 74px to the right of the thumbnail it came from (measured
 * at 1440x900, where the flight runs at 0.42 scale). The aspect ratio gives the
 * width for free: same height as the card, same ratio, so same width.
 */

/**
 * The row-to-row photo swap (plan 008).
 *
 * The operator's loop is: open Workspace → finish a Content → click the next row
 * → repeat, for hours. That click changes only the MEDIA inside the box above,
 * and it used to happen with no transition at all: `morphLayoutId` is carried
 * by the host CARD (one per thumbnail, from `useId()`), not by the selection,
 * so the element holding it never changes identity as the operator walks the
 * list. Motion has no shared-layout flight to run — the old photo unmounts and
 * the new one is simply there. The app's most repeated action had zero motion.
 *
 * Re-keying the box's `layoutId` on the Content was the obvious first guess,
 * but it makes Motion treat the pane as a DIFFERENT element, and the old one
 * unmounts the instant the new one mounts — a hard cut with a remount, worse
 * than today, and it puts the settled open/close morph (ADR-0028) at risk for
 * nothing. So the id stays exactly as it was and the fade lives on the media
 * INSIDE, keyed on the same Content id. The box, and the flight it owns, are
 * untouched.
 */
const SWAP = { duration: 0.15, ease: EASE_OUT }

type WorkspaceContentProps = (
  | { content: ContentForCarousel; product?: never }
  | { product: ContentForCarousel; content?: never }
) & {
  /** Shared-layout id for the morph — carried by the card's own box. */
  morphLayoutId?: string
  /**
   * Click on the card's photo (not its controls) closes the Workspace — the
   * dialog morphs back into the thumbnail it grew from (request 2026-09-23).
   */
  onCardClick?: () => void
}

export function WorkspaceContent({
  content,
  product,
  morphLayoutId,
  onCardClick,
}: WorkspaceContentProps) {
  const contentItem = (content ?? product)!
  const isReel = contentItem.jenis === 'reel' || mediaKindFor(contentItem.videoFilename ?? '') === 'video'
  const src = mediaProxyUrl(contentItem.videoFilename ?? contentItem.filename)

  return (
    // `items-stretch`, not `items-center`: a centred flex child does not
    // stretch, so `h-full` on the card would resolve against an auto-height
    // parent and the card would fall back to its aspect ratio — 1340px tall
    // inside an 812px pane, measured in the browser.
    //
    // `pl-[176px]` = the strip (144) + the gap (32). That is EXACTLY the width
    // the strip occupies, so the card starts flush against the pane's padding
    // box and every remaining pixel goes to the card.
    //
    // The padding is not optional: the strip is ABSOLUTELY positioned, so it
    // takes no space in this flex box. Without it the card would centre in the
    // full pane and the strip — hanging to its left — would cross the border,
    // where `overflow-hidden` silently cuts it (measured 74px lost at 1440px).
    //
    // Phones have no room for the gutter, so the card is centred there.
    //
    // This row is NOT the morphing element (see above); the card box below is.
    // It must not clip either — the strip hangs OUTSIDE that box by design.
    <div className="flex h-full min-h-0 w-full items-stretch justify-center sm:justify-start sm:pl-[176px]">
      <motion.div
        layoutId={morphLayoutId}
        className="relative aspect-[9/16] h-full max-w-full shrink-0"
      >
        {isReel ? (
          // A reel is one video, not a list of slides: the carousel body renders
          // per-product cards and has nothing to show for it. The video gets the
          // same 9:16 box so the pane reads the same whatever the jenis.
          //
          // The click-to-close layer sits UNDER the video element (z-0 vs its
          // z-10): the native controls and the play surface keep every click,
          // and only the letterboxed margins — the black bars around the video,
          // which belong to the card rather than the media — close the dialog.
          // Wiring the whole box would have made pause/play close it too.
          <div className="relative h-full w-full overflow-hidden rounded-[38px] bg-black">
            <button
              type="button"
              aria-label="Kembali ke galeri"
              onClick={onCardClick}
              className="absolute inset-0 z-0 cursor-pointer"
              tabIndex={-1}
            />
            {/* The MEDIA is what cross-fades, not the black card around it: the
                frame lives in the un-animated wrapper above, so the swap dips to
                black rather than to the pane behind.

                `mode="wait"`, not the default `"sync"`: with both photos mounted
                at once they would dissolve inside the same 9:16 frame, where a
                semi-transparent photo over a semi-transparent one reads as two
                exposures rather than one image changing. Waiting leaves a short
                dip through the card's own backdrop. `initial={false}` keeps that
                dip out of the pane's FIRST paint — the morph flies in opaque. */}
            <AnimatePresence initial={false} mode="wait">
              <motion.video
                key={contentItem.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={SWAP}
                src={src}
                controls
                playsInline
                preload="metadata"
                aria-label={`Video ${contentItem.contentCode ?? ''}`}
                className="relative z-10 h-full w-full object-contain"
              />
            </AnimatePresence>
          </div>
        ) : (
          // The photo gets the same treatment through CSS instead of a wrapper:
          // CarouselBody's internals own their clicks (variant picker, keyboard
          // cycling), so intercepting at the box level would swallow them. The
          // button is a transparent layer OVER the photo but UNDER nothing —
          // CarouselBody renders no interactive control over the photo area
          // itself (its overlay chrome is display-only here), so the layer only
          // takes the clicks the photo otherwise ignored.
          <>
            <button
              type="button"
              aria-label="Kembali ke galeri"
              onClick={onCardClick}
              className="absolute inset-0 z-10 cursor-pointer"
            />
            {/* Same fade as the reel's video, one level out: this branch's media
                is CarouselBody, whose own <img> is `h-full w-full
                object-contain` inside a 9:16 card of its own. Fading the whole
                body — rather than reaching into it for that <img> — leaves the
                component shared with the two dialog surfaces untouched. */}
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={contentItem.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={SWAP}
                // `relative h-full w-full` and NOTHING else. The card keeps
                // sizing itself inside this box, and the variant strip still
                // hangs OUTSIDE it (absolutely, against CarouselBody's own
                // relative row) — so no `overflow-hidden` here, ever.
                //
                // `relative` + auto z-index also keeps this box out of the
                // stacking order it used to be in: the card's own z-20/z-30
                // overlay chrome still competes with the close button above.
                // Opacity below 1 makes Motion promote it to a stacking context
                // for the length of the fade, which is as far as that goes.
                className="relative h-full w-full"
              >
                <ContentCarouselBody
                  products={[contentItem]}
                  initialIndex={0}
                  onClose={() => {}}
                  chrome={{ fillHeight: true, hideNavigation: true }}
                />
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </motion.div>
    </div>
  )
}
