import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { updateCommerceMetrics } from '@/lib/api-unggahan-metrics'

export const dynamic = 'force-dynamic'

/** Manual commerce input (sales / klikEtalase / revenue) — records a snapshot. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/uploaded', 'edit')
    if (!auth.ok) return auth.response

    // Accept numbers or numeric strings (form inputs send strings).
    const body = (await request.json().catch(() => null)) as
      | { sales?: number | string; klikEtalase?: number | string; revenue?: number | string }
      | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
    }
    // Coerce numeric strings from the form; reject anything non-numeric.
    const input: Record<string, number> = {}
    for (const key of ['sales', 'klikEtalase', 'revenue'] as const) {
      const raw = body[key]
      if (raw === undefined || raw === null || raw === '') continue
      const value = typeof raw === 'string' ? Number(raw.replace(/[^\d.-]/g, '')) : Number(raw)
      if (!Number.isFinite(value) || value < 0) {
        return NextResponse.json({ error: `${key} harus angka >= 0` }, { status: 400 })
      }
      input[key] = value
    }

    const db = await getDbOrThrow()
    const { id } = await params
    const result = await updateCommerceMetrics(db, id, input)
    if (!result) return NextResponse.json({ error: 'Unggahan tidak ditemukan atau tidak ada angka valid' }, { status: 404 })
    return NextResponse.json({ ok: true, delta: result.delta }, { status: 201 })
  } catch (error) {
    console.error('POST unggahan commerce failed:', error)
    return NextResponse.json({ error: 'Failed to save commerce metrics' }, { status: 500 })
  }
}
