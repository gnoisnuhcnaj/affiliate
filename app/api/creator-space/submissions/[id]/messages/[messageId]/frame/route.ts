import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { discussionFrameResponse } from '@/lib/discussion-frame-snapshot'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const { id, messageId } = await params
  return discussionFrameResponse(gate.db, id, messageId, gate.identity.id)
}
