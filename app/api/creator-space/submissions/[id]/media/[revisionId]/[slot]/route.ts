import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { creatorSpaceMediaResponse } from '@/lib/creator-space-media-response'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; revisionId: string; slot: string }> }) {
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const { id, revisionId, slot } = await params
  return creatorSpaceMediaResponse(gate.db, request, id, revisionId, slot, gate.identity.id)
}
