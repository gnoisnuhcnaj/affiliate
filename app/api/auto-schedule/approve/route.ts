import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { dispatchQueueMain, reconcileProviders } from '@/lib/provider-dispatch'

/** Legacy batch approval shares the same claim/media/provider path as Auto Post. */
export async function POST(request: Request) {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response
  const body = await request.json().catch(() => null) as { ids?: unknown } | null
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0) : []
  if (ids.length === 0 || ids.length > 100) return NextResponse.json({ error: 'Pilih 1–100 baris' }, { status: 400 })
  const db = await getDbOrThrow()
  const results: { id: string; status: string; failureReason: string | null }[] = []
  for (const id of new Set(ids)) {
    try {
      const result = await dispatchQueueMain(db, id)
      results.push({ id, status: result.stage ?? (result.ok ? 'progress' : 'failed'), failureReason: result.error ?? null })
    } catch {
      results.push({ id, status: 'failed', failureReason: 'Tidak dapat memproses publikasi — periksa konfigurasi dan media' })
    }
  }
  return NextResponse.json({ results })
}

/** Read back every provider using each stage's pinned target, not current account links. */
export async function PATCH() {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response
  try {
    const outcomes = await reconcileProviders(await getDbOrThrow())
    return NextResponse.json({ ok: true, checked: outcomes.length,
      completed: outcomes.filter((outcome) => outcome.result === 'completed').length,
      inFlight: outcomes.filter((outcome) => outcome.result === 'progress' || outcome.result === 'skipped').length,
      note: 'Tahap komentar dicatat manual',
    })
  } catch {
    return NextResponse.json({ error: 'Status publikasi tidak dapat diperiksa' }, { status: 502 })
  }
}
