import { checkCreatorPortalOrigin, requireCreatorPortal } from '@/lib/creator-portal-auth'
import { handleDiscussionUploadRequest } from '@/lib/discussion-media-upload'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = checkCreatorPortalOrigin(request)
  if (originError) return originError
  const gate = await requireCreatorPortal()
  if (!gate.ok) return gate.response
  const { id } = await params
  return handleDiscussionUploadRequest(request, gate.db, id, {
    kind: 'creator',
    id: gate.identity.id,
  })
}
