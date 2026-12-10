import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { discussionUploadedMediaResponse } from '@/lib/discussion-media-upload'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const { id, messageId } = await params
  return discussionUploadedMediaResponse(request, gate.db, id, messageId, gate.identity.id)
}
