'use client'

import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import { GalleryGrid, type GalleryPhoto } from './gallery-grid'

// Gallery view on the Content page. Filtering and registry-name resolution
// (ADR-0001) already happen in ContentViewSwitcher; this wrapper only adds
// the motion entrance around GalleryGrid's thumbnail grid + carousel.
export function ContentAlbumView({
  photos,
  autoOpenItemId,
}: {
  photos: GalleryPhoto[]
  /** Deep-linked item id passed straight through to the grid. */
  autoOpenItemId?: string | null
}) {
  return (
    <InView
      viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
      variants={{
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
      }}
    >
      <motion.div
        variants={{ hidden: { opacity: 0, y: 8 }, visible: { opacity: 1, y: 0 } }}
      >
        <GalleryGrid initialPhotos={photos} autoOpenItemId={autoOpenItemId} />
      </motion.div>
    </InView>
  )
}
