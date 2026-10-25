import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { discussionReadPost } from '@/lib/discussion-read-route'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  return discussionReadPost(request, gate.db, (await params).id, { kind: 'freelancer', id: gate.identity.id })
}
