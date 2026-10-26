# 010 — Respect reduced motion on Creator Space overlays

- **Status**: IMPLEMENTED — focused automated checks pass; browser QC pending
- **Commit**: 703db67 (working tree contains uncommitted Creator Space work)
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: Creator Space overlay call sites and focused tests

## Problem

`components/ui/dialog.tsx:64` includes `data-open:zoom-in-95` / `data-closed:zoom-out-95`. `components/ui/popover.tsx:33` includes zoom and directional slide. These CSS animations are not controlled by MotionConfig.

Current Creator Space history content uses:
```tsx
className={cn(theme.space, 'max-h-[85dvh] overflow-y-auto p-6 sm:max-w-3xl sm:p-8')}
```

## Target

Only Creator Space overlays should drop transform-based entrance/exit when `prefers-reduced-motion: reduce` is set. Use call-site `motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none` so the reduced override wins over the more-specific `data-open:animate-in` / `data-closed:animate-out` rules (plain `motion-reduce:animate-none` loses to those selectors). Keep focus management, escape dismissal, trigger origin, normal-mode animation and all colors unchanged. Do not alter shared primitives or global motion defaults.

## Repo conventions to follow

Creator Space uses Radix shadcn Dialog/Popover and `cn` from `@/lib/utils`. Existing motion preference handling: `components/creator-space-workspace.tsx:291` uses `motion-reduce:transition-none`. History portals carry the scoped CSS module class explicitly.

## Steps

1. Re-read Creator Space Portal, ReviewPanel, DevelopmentPreview and DiscussionFollowers overlay call sites; enumerate DialogContent, AlertDialogContent and PopoverContent actually used by this feature. Follow shared components only if Creator Space can pass a local class without global changes.
2. Add reduced-motion open/closed animation overrides to the scoped overlay content call sites. Do not change durations/curves in normal mode. Overlay fade may remain; no added movement.
3. Add focused coverage for local reduced-motion classes. Compiled Tailwind utility CSS was inspected; browser computed-style checks remain pending. Test portals rather than assuming ancestor classes propagate.

## Boundaries

- NEVER edit `components/core/border-trail.tsx`, BorderTrail call sites, loop, speed, thickness, colors, keys or reduced-motion fallback.
- No shared primitive edits, new dependencies, auth/backend/data changes, or layout redesign.
- Preserve dirty files. No commits/push unless separately authorized. No opening disk PGlite while dev owns it.
- If code drift invalidates excerpts, re-evaluate before editing.

## Verification

- `corepack pnpm exec tsc --noEmit`; focused tests and lint on touched files; `git diff --check`.
- In Ego task space Affiliate-QC, authenticated local session or DB-free fixture: open history, avatar popover, review confirmation under normal/reduced preferences. Under reduce, content animationName must be none; focus trap, Escape and focus restoration work. Normal mode unchanged.
- Compiled utility CSS verified the media-query reduced selectors are emitted after `data-open:animate-in` and `data-closed:animate-out`; browser computed-style and interaction checks remain pending. Close QC tabs.
- Done when reduced overlays have no zoom/slide and border trails/source remain unchanged. If browser unavailable, report QC pending.
