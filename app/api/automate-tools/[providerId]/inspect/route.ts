import { NextResponse } from 'next/server'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getDbOrThrow } from '@/db'
import { inspectBufferConnection } from '@/lib/buffer-connection'

export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const gate = await requirePagePermission('/accounts', 'manage')
  if (!gate.ok) return gate.response
  const { providerId } = await params
  if (providerId !== 'buffer') return NextResponse.json({ error: 'Pemeriksaan API key tidak tersedia untuk tool ini' }, { status: 400 })
  const body: unknown = await request.json().catch(() => null)
  const apiKey = body && typeof body === 'object' && 'apiKey' in body && typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
  if (!apiKey || apiKey.length > 4096) return NextResponse.json({ error: 'API key wajib diisi dan maksimal 4096 karakter' }, { status: 400 })
  try {
    const result = await inspectBufferConnection(await getDbOrThrow(), apiKey)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Buffer tidak dapat diperiksa — periksa API key, izin, dan koneksi' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
