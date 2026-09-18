'use client'

import { mediaKindFor, mediaProxyUrl } from '@/lib/photos'
import { CarouselBody, type ProductForCarousel } from './product-carousel-modal'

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
 */
export function WorkspaceContent({ product }: { product: ProductForCarousel }) {
  const isReel = product.jenis === 'reel' || mediaKindFor(product.videoFilename ?? '') === 'video'
  const src = mediaProxyUrl(product.videoFilename ?? product.filename)

  return (
    // `items-stretch`, not `items-center`: a centred flex child does not
    // stretch, so `h-full` on the card would resolve against an auto-height
    // parent and the card would fall back to its aspect ratio — 1340px tall
    // inside an 812px pane, measured in the browser.
    //
    // `pl-44` reserves the slide strip's column (144px strip + 32px gap = 176px,
    // rounded up) BEFORE the card is centred in what is left. Without it the
    // card centres in the full pane and the strip — which hangs to its LEFT —
    // is pushed out of the pane, where `overflow-hidden` silently clips it:
    // measured 52px cut off at 1280px, 7px at 1440px.
    <div className="flex h-full min-h-0 w-full items-stretch justify-center pl-44">
      {isReel ? (
        // A reel is one video, not a list of slides: the carousel body renders
        // per-product cards and has nothing to show for it. The video gets the
        // same 9:16 box so the pane reads the same whatever the jenis.
        <div className="relative aspect-[9/16] h-full max-w-full overflow-hidden rounded-[38px] bg-black">
          <video
            src={src}
            controls
            playsInline
            preload="metadata"
            aria-label={`Video ${product.contentCode ?? ''}`}
            className="h-full w-full object-contain"
          />
        </div>
      ) : (
        <CarouselBody
          products={[product]}
          initialIndex={0}
          onClose={() => {}}
          chrome={{ fillHeight: true, hideNavigation: true }}
        />
      )}
    </div>
  )
}
