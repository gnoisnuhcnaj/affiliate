'use client';

import { cn } from '@/lib/utils';
import { motion, type Transition, type TargetAndTransition } from 'motion/react';

export type GlowEffectProps = {
  className?: string;
  style?: React.CSSProperties;
  colors?: string[];
  mode?:
    | 'rotate'
    | 'pulse'
    | 'breathe'
    | 'colorShift'
    | 'flowHorizontal'
    | 'static';
  blur?:
    | number
    | 'softest'
    | 'soft'
    | 'medium'
    | 'strong'
    | 'stronger'
    | 'strongest'
    | 'none';
  transition?: Transition;
  scale?: number;
  duration?: number;
};

/**
 * Multicolor glow behind a control — verbatim port of ibelick/
 * motion-primitives' components/core/glow-effect.tsx (the component behind
 * the 21st.dev snippet), plus repo hygiene (aria-hidden, TS strict).
 *
 * Construction notes that MATTER (learned the hard way — two rewrites):
 * - It is ONE absolutely-positioned layer whose BACKGROUND is animated
 *   between gradient strings. Do NOT rebuild it as N stacked solid-color
 *   layers breathing past the host edges: five overlapping saturated fills
 *   read as a fat cloud even at modest blur.
 * - In colorShift the SIZE never animates — the glow stays pinned at
 *   scale*100% and only hues move; thickness comes solely from the blur
 *   preset (soft = Tailwind blur-sm = 8px here).
 */
export function GlowEffect({
  className,
  style,
  colors = ['#FF5733', '#33FF57', '#3357FF', '#F1C40F'],
  mode = 'rotate',
  blur = 'medium',
  transition,
  scale = 1,
  duration = 5,
}: GlowEffectProps) {
  const BASE_TRANSITION: Transition = {
    repeat: Infinity,
    duration: duration,
    ease: 'linear',
  };

  const animations: Record<NonNullable<GlowEffectProps['mode']>, TargetAndTransition> = {
    rotate: {
      background: [
        `conic-gradient(from 0deg at 50% 50%, ${colors.join(', ')})`,
        `conic-gradient(from 360deg at 50% 50%, ${colors.join(', ')})`,
      ],
      transition: {
        ...(transition ?? BASE_TRANSITION),
      },
    },
    pulse: {
      background: colors.map(
        (color) =>
          `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 100%)`,
      ),
      scale: [1 * scale, 1.1 * scale, 1 * scale],
      opacity: [0.5, 0.8, 0.5],
      transition: {
        ...(transition ?? {
          ...BASE_TRANSITION,
          repeatType: 'mirror',
        }),
      },
    },
    breathe: {
      background: [
        ...colors.map(
          (color) =>
            `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 100%)`,
        ),
      ],
      scale: [1 * scale, 1.05 * scale, 1 * scale],
      transition: {
        ...(transition ?? {
          ...BASE_TRANSITION,
          repeatType: 'mirror',
        }),
      },
    },
    colorShift: {
      background: colors.map((color, index) => {
        const nextColor = colors[(index + 1) % colors.length];
        return `conic-gradient(from 0deg at 50% 50%, ${color} 0%, ${nextColor} 50%, ${color} 100%)`;
      }),
      transition: {
        ...(transition ?? {
          ...BASE_TRANSITION,
          repeatType: 'mirror',
        }),
      },
    },
    flowHorizontal: {
      background: colors.map((color) => {
        const nextColor = colors[(colors.indexOf(color) + 1) % colors.length];
        return `linear-gradient(to right, ${color}, ${nextColor})`;
      }),
      transition: {
        ...(transition ?? {
          ...BASE_TRANSITION,
          repeatType: 'mirror',
        }),
      },
    },
    static: {
      background: `linear-gradient(to right, ${colors.join(', ')})`,
    },
  };

  // Preset names resolve to STATIC Tailwind classes so the scanner keeps
  // them (blur-sm = 8px in Tailwind v4). The numeric branch can't be a
  // runtime-built `blur-[Npx]` class — JIT never sees it — hence an inline
  // filter there (small deviation from upstream, which has that bug).
  const getBlurClass = (blur: GlowEffectProps['blur']) => {
    const presets = {
      softest: 'blur-xs',
      soft: 'blur-sm',
      medium: 'blur-md',
      strong: 'blur-lg',
      stronger: 'blur-xl',
      strongest: 'blur-xl',
      none: 'blur-none',
    } as const;

    return typeof blur === 'number' ? undefined : presets[blur ?? 'medium'];
  };
  const numericBlur = typeof blur === 'number' ? `blur(${blur}px)` : undefined;

  return (
    // pointer-events-none + aria-hidden: purely decorative backdrop; the host
    // control carries all semantics.
    <motion.div
      aria-hidden
      style={
        {
          ...style,
          filter: numericBlur,
          '--scale': scale,
          willChange: 'transform',
          backfaceVisibility: 'hidden',
        } as React.CSSProperties
      }
      animate={animations[mode]}
      className={cn(
        'pointer-events-none absolute inset-0 h-full w-full',
        'scale-[var(--scale)] transform-gpu',
        getBlurClass(blur),
        className
      )}
    />
  );
}
