# 012 — Scope version-tab transitions without touching the border trail

- **Status**: IMPLEMENTED — focused automated checks pass; browser QC pending
- **Commit**: 703db67 (dirty working tree)
- **Severity**: LOW
- **Category**: Performance and predictability
- **Estimated scope**: one Creator Space TabsTrigger call site and tests

## Problem

`components/ui/tabs.tsx:66` ships `transition-all`. Creator Space version tabs inherit it at `components/creator-space-workspace.tsx:85`:
```tsx
<TabsTrigger key={item.id} value={item.id} className="relative overflow-hidden">
```
No measured dropped frames were established. This is defensive narrowing only. plans/README.md previously deferred changing shared upstream primitives; this plan respects that decision.

## Target

At this call site only, use:
```tsx
className="relative overflow-hidden transition-colors"
```
Preserve current duration/easing and the primitive's opacity underline transition. No changes to visual styling, selection or keyboard semantics. `cn` must merge away transition-all; verify computed transition-property, not string presence.

## Repo conventions to follow

Reuse shadcn Tabs as installed. No dependency install. Existing css token `--ease-out-strong` and Motion defaults exist; no new tokens needed for this scope.

## Steps

1. Read the shared TabsTrigger primitive and its cn merge behavior; do not edit the primitive.
2. Add transition-colors solely to the Creator Space version TabsTrigger className.
3. Verify `cn` merged output and compiled transition rules. Confirm browser computed transition-property, color/background/border behavior and geometry are not transitioned (browser check pending).

## Boundaries — mandatory

- The BorderTrail JSX nested inside this exact TabsTrigger is PROTECTED. Do not alter, remove, rekey, retime, restyle or wrap it.
- `components/core/border-trail.tsx`, table selection trail, loop/speed/thickness/colors/reduced-motion trail fallback are all untouched.
- No editing shared primitives, no stagger, no geometry/height animation, no layout or API changes.
- Preserve dirty work. Active checkout only. No commit/push, no opening disk PGlite or starting/stopping servers.

## Verification

- tsc, focused tests, lint and diff check.
- Browser Affiliate-QC: cycle version tabs with pointer and arrow keys; selection updates immediately, underline works, trail keeps exactly the previous appearance/speed. Inspect transition-property (not all); normal and reduced preferences.
- Compare BorderTrail source and call-site fragments against pre-change diff. No modifications allowed.
- Close QC tabs; report blocked browser checks honestly.
