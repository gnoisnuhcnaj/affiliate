/**
 * Canonical domain entry point for `/uploaded` and `/api/uploaded/*` (ADR-0082).
 *
 * Physical PostgreSQL tables (`unggahans`, `unggahan_products`,
 * `unggahan_cart_products`, `unggahan_metrics`) and legacy `lib/api-unggahan.ts`
 * imports remain intact so existing callers and data stay untouched.
 */
export * from './api-unggahan'
export type {
  UnggahanView as UploadedView,
  UnggahanInput as UploadedInput,
} from './api-unggahan'
export {
  UnggahanDuplicateError as UploadedDuplicateError,
  validateUnggahan as validateUploaded,
  listUnggahans as listUploaded,
  hasUnggahanForPlatform as hasUploadedForPlatform,
  createUnggahan as createUploaded,
  updateUnggahan as updateUploaded,
  getUnggahanProductIds as getUploadedProductIds,
  deleteUnggahan as deleteUploaded,
} from './api-unggahan'
