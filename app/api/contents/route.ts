import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { createContent, listContents, validateContent, validatePicIsStaff } from '@/lib/api-contents'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const items = await listContents(db)
    return NextResponse.json({ contents: items })
  } catch (error) {
    console.error('GET contents failed:', error)
    return NextResponse.json({ error: 'Failed to fetch contents' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as
      | {
          name?: string
          type?: string
          photoFilename?: string
          videoFilename?: string
          slides?: string[]
          productIds?: string[]
          gdriveLink?: string
          picId?: string
          notes?: string
        }
      | null

    const validationError = validateContent(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })
    if (!body!.picId) return NextResponse.json({ error: 'PIC wajib dipilih' }, { status: 400 })

    const db = await getDbOrThrow()
    const picError = await validatePicIsStaff(db, body!.picId)
    if (picError) return NextResponse.json({ error: picError }, { status: 400 })

    const id = await createContent(db, {
      name: body!.name!,
      type: body!.type!,
      photoFilename: body?.photoFilename,
      videoFilename: body?.videoFilename,
      slides: body?.slides ?? [],
      productIds: body?.productIds ?? [],
      gdriveLink: body?.gdriveLink,
      picId: body!.picId!,
      notes: body?.notes,
    })
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST contents failed:', error)
    return NextResponse.json({ error: 'Failed to create content' }, { status: 500 })
  }
}
