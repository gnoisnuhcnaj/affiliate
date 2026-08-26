'use client';

import { useEffect, type ReactNode } from 'react';
import type { Transition, Variants } from 'motion/react';
import {
  MorphingDialog,
  MorphingDialogContainer,
  MorphingDialogContent,
  MorphingDialogTitle,
  MorphingDialogTrigger,
  useMorphingDialog,
} from '@/components/core/morphing-dialog';
import {
  CarouselBody,
  type ProductCarouselModalProps,
} from './product-carousel-modal';
import { CAROUSEL_DRAWER_WIDTH } from './product-detail-drawer';

// Quick-but-soft spring for the thumbnail→card expansion; MotionConfig applies
// it to the backdrop fade too, and at this stiffness the bounce reads as ease.
const MORPH_TRANSITION: Transition = { type: 'spring', stiffness: 300, damping: 32 };

/**
 * CarouselBody hosted inside a MorphingDialog: onClose (X button, drawer
 * delete, Esc, click-outside) all funnel into the dialog context's close.
 */
function MorphBody({
  onClose,
  ...rest
}: Omit<ProductCarouselModalProps, 'onClose'> & { onClose?: () => void }) {
  const { setIsOpen } = useMorphingDialog();
  return (
    <CarouselBody
      {...rest}
      onClose={() => {
        onClose?.();
        setIsOpen(false);
      }}
    />
  );
}

/**
 * Deep-link support (/content?item=…): opens the dialog right after mount so
 * the composition morphs out of its own thumbnail exactly like a manual click.
 */
function AutoOpen({ enabled }: { enabled: boolean }) {
  const { setIsOpen } = useMorphingDialog();
  useEffect(() => {
    if (enabled) setIsOpen(true);
  }, [enabled, setIsOpen]);
  return null;
}

/**
 * Photo-card surface of the carousel: `card` renders INSIDE the
 * MorphingDialogTrigger button, so clicking the thumbnail morphs it into the
 * full carousel composition (shared layoutId). Row-triggered surfaces keep
 * using the plain ProductCarouselModal — a row morphs awkwardly.
 */
export function ProductCarouselMorph({
  card,
  cardClassName,
  cardVariants,
  autoOpen = false,
  ...body
}: {
  /** Card visuals rendered inside the trigger button. */
  card: ReactNode;
  /** Classes for the trigger (rounding, border, hover states...). */
  cardClassName?: string;
  /** Entrance variants passed through (grid InView stagger). */
  cardVariants?: Variants;
  /** Open programmatically on mount (deep-link ?item={id}). */
  autoOpen?: boolean;
} & Omit<ProductCarouselModalProps, 'onClose'> & { onClose?: () => void }) {
  return (
    <MorphingDialog transition={MORPH_TRANSITION}>
      <AutoOpen enabled={autoOpen} />
      <MorphingDialogTrigger className={cardClassName} variants={cardVariants}>
        {card}
      </MorphingDialogTrigger>
      <MorphingDialogContainer>
        <MorphingDialogContent
          // Same box as the Radix shell's DialogContent so both surfaces render
          // the composition identically. overflow-visible OVERRIDES upstream's
          // default overflow-hidden — without this the floating variant strip
          // (absolute, hangs left of the card) gets clipped.
          className={`${CAROUSEL_DRAWER_WIDTH} sm:w-[min(calc((100dvh-120px)*9/16+6rem),calc(100%-2rem))] sm:px-12 max-w-none sm:max-w-none gap-0 border-0 bg-transparent p-0 ring-0 shadow-none overflow-visible`}
        >
          <MorphingDialogTitle className="sr-only">
            Foto produk: {body.products[body.initialIndex]?.productName ?? ''}
          </MorphingDialogTitle>
          <MorphBody {...body} />
        </MorphingDialogContent>
      </MorphingDialogContainer>
    </MorphingDialog>
  );
}
