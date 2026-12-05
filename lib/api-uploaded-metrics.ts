/**
 * Canonical metrics entry point for `/api/uploaded/*` (ADR-0082).
 *
 * Delegates directly to `lib/api-unggahan-metrics.ts` so both canonical
 * dashboard routes and `/api/agent/unggahan-metrics/*` share one implementation.
 */
export * from './api-unggahan-metrics'
export type { QueuedUnggahan as QueuedUploaded } from './api-unggahan-metrics'
