import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { creatorSpaceMediaResponse } from '@/lib/creator-space-media-response'

export async function GET(request: Request, { params }: { params: Promise<{ id: string; revisionId: string; slot: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view')
  if (!gate.ok) return gate.response
  const { id, revisionId, slot } = await params
  return creatorSpaceMediaResponse(await getDbOrThrow(), request, id, revisionId, slot)
}
