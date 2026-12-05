'use client'

/**
 * Canonical Content-domain exports over the shared 9:16 carousel primitive (ADR-0082).
 *
 * `components/product-carousel-modal.tsx` stays intact for Brand Product surfaces
 * and existing prop-forwarding tests (`tests/carousel-report-actions.test.ts`).
 */
export type {
  ProductForCarousel as ContentForCarousel,
  ProductCarouselModalProps as ContentCarouselModalProps,
} from './product-carousel-modal'
export {
  CarouselBody as ContentCarouselBody,
  ProductCarouselModal as ContentCarouselModal,
} from './product-carousel-modal'
