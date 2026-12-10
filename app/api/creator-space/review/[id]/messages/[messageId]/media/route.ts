import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { discussionUploadedMediaResponse } from '@/lib/discussion-media-upload'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view')
  if (!gate.ok) return gate.response
  const { id, messageId } = await params
  return discussionUploadedMediaResponse(request, await getDbOrThrow(), id, messageId)
}
