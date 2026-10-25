import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { discussionGet, discussionPost } from '@/lib/creator-space-discussion-route'
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  return discussionGet(request, gate.db, (await params).id, gate.identity.id)
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  return discussionPost(request, gate.db, (await params).id, { kind: 'freelancer', id: gate.identity.id, name: gate.identity.name })
}
