import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { reconcileProviders } from '@/lib/provider-dispatch'

/** Legacy batch approval shares the same claim/media/provider path as Auto Post. */
export async function POST(request: Request) {
  const auth = await requirePagePermission('/content', 'edit')
  if (!auth.ok) return auth.response
  const fetchSite = request.headers.get('sec-fetch-site')
  if (
    (request.headers.has('origin') ||
      request.headers.has('cookie') ||
      (fetchSite !== null && fetchSite !== 'same-origin')) &&
    !sameOriginMutation(request)
  ) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
  }
  const body = await request.json().catch(() => null) as { ids?: unknown } | null
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0) : []
  if (ids.length === 0 || ids.length > 100) return NextResponse.json({ error: 'Pilih 1–100 baris' }, { status: 400 })
  return NextResponse.json({ error: 'Gunakan Auto Post untuk menentukan tanggal dan jam jadwal' }, { status: 400 })
}

/** Read back every provider using each stage's pinned target, not current account links. */
export async function PATCH(request: Request) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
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
