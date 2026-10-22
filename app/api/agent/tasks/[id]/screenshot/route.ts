import { NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { agentScreenshotObjectKey } from '@/lib/media-object-key'
import { getDbOrThrow } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { attachFailureScreenshot, getAssignedTask } from '@/lib/api-tasks'
import { extensionFor, validatePhoto } from '@/lib/photos'
import { r2Configured, uploadPhoto } from '@/lib/r2'

export const dynamic = 'force-dynamic'

/**
 * Agent uploads a screenshot of the blocker that prevented it from posting.
 * The bytes go to object storage; the stored filename is recorded on the task.
 * The agent uploads the screenshot BEFORE reporting the task as failed.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const { id } = await params

  if (!r2Configured()) {
    return NextResponse.json(
      { error: 'Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)' },
      { status: 503 },
    )
  }

  // Validate the task state BEFORE uploading — otherwise a rejected request
  // would leave orphan bytes in object storage.
  const db = await getDbOrThrow()
  const task = await getAssignedTask(db, id)
  if (!task) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
  const file = form.get('screenshot')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Field "screenshot" wajib berisi file gambar' }, { status: 400 })

  const validationError = validatePhoto(file.type, file.size)
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

  const buffer = new Uint8Array(await file.arrayBuffer())
  const filename = agentScreenshotObjectKey(nanoid(), extensionFor(file.type))
  await uploadPhoto(filename, buffer, file.type)

  const ok = await attachFailureScreenshot(db, id, filename)
  if (!ok) return NextResponse.json({ error: 'task not in assigned state' }, { status: 409 })
  return NextResponse.json({ ok: true, filename })
}
