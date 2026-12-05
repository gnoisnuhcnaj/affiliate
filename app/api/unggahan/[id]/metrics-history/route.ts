/** Compatibility shim for canonical `/api/uploaded/[id]/metrics-history` (ADR-0082). */
export const dynamic = 'force-dynamic'
export { GET } from '@/app/api/uploaded/[id]/metrics-history/route'
