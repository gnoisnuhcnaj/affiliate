# 011 — Make keyboard message navigation instant

- **Status**: IMPLEMENTED — async intent tests pass; browser QC pending
- **Commit**: 703db67 (dirty working tree)
- **Severity**: MEDIUM
- **Category**: Purpose and frequency
- **Estimated scope**: creator-space-workspace.tsx and focused tests

## Problem

`components/creator-space-workspace.tsx:193` scrolls to quoted messages with:
```tsx
behavior: reduceMotion ? 'instant' : 'smooth'
```
The new-message button at line 291 uses the same condition. Keyboard activation receives smooth movement too.

## Target

Keyboard/assistive activation (React click `event.detail === 0`) scrolls instantly. Pointer activation may remain smooth, unless reduced motion is requested. No change to loading older pages, message selection, read receipt rules, composer drafts or scroll anchoring.

## Repo conventions to follow

Use existing `useReducedMotion()` and early returns. Existing scroll state uses timelineRef, prependAnchor, stickToBottom. Do not replace these mechanisms. No new motion dependency or easing: native smooth scroll retains native timing.

## Steps

1. Read jumpToMessage, scrollToMessage and quote/new-message onClick handlers in full; trace delayed page loading before changing signatures.
2. Pass an explicit `ScrollBehavior` determined at activation through async jump-to-message loading into final reveal. Do not lose keyboard intent while awaiting network.
3. For quoted message and new-message buttons choose `instant` if reduceMotion OR event.detail === 0; otherwise `smooth`.
4. Add component tests for keyboard, pointer, reduced preference and delayed-loaded target behavior. Conversation-specific React keys and request-version guards prevent a delayed target from crossing into another selection; browser checks remain pending.

## Boundaries

- BorderTrail component AND all its call sites/configuration are strictly untouched.
- No shared Button edits, data/API changes, scroll anchoring rewrite or new entrance animations.
- Work active checkout only; preserve unrelated changes. No commit/push. Do not start/stop user's DB dev server or open disk data/pg.

## Verification

- tsc, focused tests, touched-file lint and diff check.
- Automated tests cover keyboard, pointer, reduced preference and asynchronous older-page quote targets. Browser Affiliate-QC must still verify real scroll behavior, unread target, load-more preservation and text draft retention.
- Check real scroll behavior, not only class/static source. Close QC tabs. No claim of browser completion if blocked by login.
