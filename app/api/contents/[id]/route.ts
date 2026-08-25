import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requireAuth } from '@/lib/api-auth-middleware'
import { deleteContent, updateContent, validatePicIsStaff } from '@/lib/api-contents'
import { deletePhoto } from '@/lib/r2'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const body = (await request.json().catch(() => null)) as
      | {
          name?: string
          photoFilename?: string | null
          videoFilename?: string | null
          slides?: string[]
          productIds?: string[]
          gdriveLink?: string | null
          picId?: string
          notes?: string | null
        }
      | null
    if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

    const db = await getDbOrThrow()
    let picError: string | null = null
    if (body.picId !== undefined) picError = await validatePicIsStaff(db, body.picId)
    if (picError) return NextResponse.json({ error: picError }, { status: 400 })

    const removedKeys = await updateContent(db, id, {
      name: body.name,
      photoFilename: body.photoFilename,
      videoFilename: body.videoFilename,
      slides: body.slides,
      productIds: body.productIds,
      gdriveLink: body.gdriveLink,
      picId: body.picId,
      notes: body.notes,
    })
    for (const key of removedKeys) {
      await deletePhoto(key) // best-effort; media yang tidak lagi dirujuk dihapus dari bucket
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Update content failed:', error)
    return NextResponse.json({ error: 'Failed to update content' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const { id } = await params
    const db = await getDbOrThrow()
    const result = await deleteContent(db, id)
    if (!result.ok) {
      return NextResponse.json(
        { error: `Content tidak bisa dihapus karena masih punya ${result.usedBy} unggahan. Hapus unggahannya dulu.` },
        { status: 409 },
      )
    }
    for (const key of result.storageKeys) {
      await deletePhoto(key) // best-effort; no-op tanpa env storage
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete content failed:', error)
    return NextResponse.json({ error: 'Failed to delete content' }, { status: 500 })
  }
}
