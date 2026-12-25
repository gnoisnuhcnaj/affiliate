import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { registerCreatorSpaceContent } from '@/lib/creator-space-content-import'
import { parseTagIds } from '@/lib/api-tags'
export const maxDuration = 300
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePagePermission('/creator-space', 'manage'); if (!gate.ok) return gate.response
  const contentGate = await requirePagePermission('/content', 'edit'); if (!contentGate.ok) return contentGate.response
  const fetchSite = request.headers.get('sec-fetch-site')
  if (
    (request.headers.has('origin') ||
      request.headers.has('cookie') ||
      (fetchSite !== null && fetchSite !== 'same-origin')) &&
    !sameOriginMutation(request)
  ) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  }
  const body: {
    attemptId?: unknown
    expectedRevision?: unknown
    productIds?: unknown
    picMemberId?: unknown
    creationMethod?: unknown
    tagIds?: unknown
    accountUsername?: unknown
    caption?: unknown
    secondCaption?: unknown
    preparePublication?: unknown
  } | null = await request.json().catch(() => null)
  if (!body || typeof body.attemptId !== 'string' || !body.attemptId.trim() || typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || !Array.isArray(body.productIds) || body.productIds.some((id) => typeof id !== 'string') || typeof body.picMemberId !== 'string' || typeof body.creationMethod !== 'string') return NextResponse.json({ error: 'Pilih produk, PIC dan metode creation' }, { status: 400 })
  if (body.accountUsername !== undefined && body.accountUsername !== null && typeof body.accountUsername !== 'string') {
    return NextResponse.json({ error: 'Akun Konten tidak valid' }, { status: 400 })
  }
  if (body.caption !== undefined && body.caption !== null && (typeof body.caption !== 'string' || body.caption.length > 10_000)) {
    return NextResponse.json({ error: 'Caption publikasi tidak valid' }, { status: 400 })
  }
  if (body.secondCaption !== undefined && (typeof body.secondCaption !== 'string' || body.secondCaption.length > 10_000)) {
    return NextResponse.json({ error: 'Caption kedua tidak valid' }, { status: 400 })
  }
  if (body.preparePublication !== undefined && typeof body.preparePublication !== 'boolean') {
    return NextResponse.json({ error: 'Opsi persiapan publikasi tidak valid' }, { status: 400 })
  }
  try {
    return NextResponse.json(await registerCreatorSpaceContent(await getDbOrThrow(), (await params).id, {
      attemptId: body.attemptId,
      expectedRevision: body.expectedRevision,
      productIds: body.productIds as string[],
      picMemberId: body.picMemberId,
      creationMethod: body.creationMethod,
      tagIds: parseTagIds(body.tagIds ?? []),
      ...(body.accountUsername !== undefined ? { accountUsername: body.accountUsername } : {}),
      ...(body.caption !== undefined ? { caption: body.caption } : {}),
      ...(body.secondCaption !== undefined ? { secondCaption: body.secondCaption } : {}),
      ...(body.preparePublication !== undefined ? { preparePublication: body.preparePublication } : {}),
    }))
  }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Impor gagal' }, { status: 409 }) }
}
