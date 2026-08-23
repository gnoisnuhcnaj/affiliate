'use client'

import { motion } from 'motion/react'
import { InView } from '@/components/core/in-view'
import { GalleryGrid, type GalleryPhoto } from './gallery-grid'
import type { UploadableProduct } from '@/components/gallery-upload-sheet'

// Album View on the Content page — the same thumbnail language as the
// carousel card: 20px radius, 16px text, 16px padding. Filtering and the
// carousel/drawer interaction live in GalleryGrid; this wrapper only adds
// the motion entrance so both views feel consistent.
export function ContentAlbumView({ photos, products }: { photos: GalleryPhoto[]; products: UploadableProduct[] }) {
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
        <GalleryGrid initialPhotos={photos} products={products} />
      </motion.div>
    </InView>
  )
}
