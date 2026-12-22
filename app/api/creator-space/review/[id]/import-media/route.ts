import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { getCreatorSpaceMediaStatus, stageCreatorSpaceMedia } from '@/lib/creator-space-content-import'

export const maxDuration = 300
export const dynamic = 'force-dynamic'
const validRevision = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'view')
  if (!gate.ok) return gate.response
  const revision = Number(new URL(request.url).searchParams.get('expectedRevision'))
  if (!validRevision(revision)) return NextResponse.json({ error: 'Versi kiriman tidak valid' }, { status: 400 })
  try { return NextResponse.json(await getCreatorSpaceMediaStatus(await getDbOrThrow(), (await params).id, revision), { headers: { 'Cache-Control': 'no-store' } }) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Status upload belum dapat diperiksa' }, { status: 409, headers: { 'Cache-Control': 'no-store' } }) }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'manage')
  if (!gate.ok) return gate.response
  const contentGate = await requirePagePermission('/content', 'edit')
  if (!contentGate.ok) return contentGate.response
  const fetchSite = request.headers.get('sec-fetch-site')
  if (
    (request.headers.has('origin') ||
      request.headers.has('cookie') ||
      (fetchSite !== null && fetchSite !== 'same-origin')) &&
    !sameOriginMutation(request)
  ) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }
  const body: { expectedRevision?: unknown } | null = await request.json().catch(() => null)
  if (!body || !validRevision(body.expectedRevision)) return NextResponse.json({ error: 'Versi kiriman tidak valid' }, { status: 400 })
  try {
    const result = await stageCreatorSpaceMedia(await getDbOrThrow(), (await params).id, body.expectedRevision)
    return NextResponse.json(result, { status: result.status === 'importing' ? 202 : 200, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload belum dapat dimulai'
    return NextResponse.json({ error: message }, { status: message.includes('belum dikonfigurasi') ? 503 : 409 })
  }
}
