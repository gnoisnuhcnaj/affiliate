import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { discussionFrameResponse } from '@/lib/discussion-frame-snapshot'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view')
  if (!gate.ok) return gate.response
  const { id, messageId } = await params
  return discussionFrameResponse(await getDbOrThrow(), id, messageId)
}
