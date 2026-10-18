# Threads satu langkah — verification

## Implemented

Threads stage configuration now main-only. UI filters historical comment rows without deleting them; Workspace overall/chips project only applicable main status. Facebook retains its separate comment stage. Material editor stays available as Komentar / Balasan Threads.

Buffer main input includes composed saved reply; provider receives root text/media plus reply in metadata.threads.thread. Submitted caption/reply are captured before network in immutable JSON snapshot. Standalone comment capability stays false; bundled capability explicit. PostNify Auto Threads refused rather than dropping reply.

Reconciliation verifies sent root permalink and exactly two metadata texts matching snapshot before completion. Unverified/partial/provider-failed bundle remains unknown and does not authorize retry. Successful handoff stores actual reply on the one Unggahan without fabricating a reply URL. Legacy root-only attempts retain legacy semantics. One-shot live experiment POST now410 without credentials/network.

## Validation

- Latest focused suite:142 tests /13 files PASS. TypeScript PASS. Touched lint0errors; diff-checkPASS.
- Tests cover payload root media+reply exactly once, Threads stage+Facebook stage, bundled actual reply persistence/idempotent reconciliation, partial/error unknown, provider pin despite account relink, generic Facebook dispatch/manual protections, legacy recovery, client boundary.
- Generic two-stage tests moved from Threads fixtures to Facebook to retain the original guarantees; dedicated Threads tests cover the new behavior.
- Browser Affiliate-QC: Content013 → Auto Schedule tab via trusted click → Threads accordion. Completed and only Posting/Open visible; no separate Comment step; saved reply editor remains. Legacy original root stays unchanged. No publish or provider status-check button clicked during QC. All QC tabs closed.
- Screenshot capture timeout: DOM functional checks succeeded, visual screenshot verification incomplete. Full suite/production build not run while dev server remains active (PID85616 port3000). Graceful stop required for remaining full validation; no force kill or parallel data/pg open.

## Scope

No additional real publication beyond the earlier explicitly authorized one-shot test. No credential changes, production DB access, commit/push/deploy. No new schema migration for bundle; nullable backward-compatible JSON snapshot fields reuse migration0042. Sync's0043 remains separate pending startup migration/QC work.

See ADR-0039 and buffer-thread-test-2026-10-12.md for rationale and live evidence.
