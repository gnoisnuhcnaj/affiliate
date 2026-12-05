/** Compatibility shim for canonical `/api/uploaded/[id]` (ADR-0082). */
export const dynamic = 'force-dynamic'
export { PATCH, DELETE } from '@/app/api/uploaded/[id]/route'
