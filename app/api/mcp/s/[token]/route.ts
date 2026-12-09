import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { handleScopedFounderMcpPost, resolveActiveProfileByToken } from '@/lib/agent-ai-profiles'

export const dynamic = 'force-dynamic'

/**
 * Founder-scoped Remote MCP endpoint (`POST /api/mcp/s/[token]`).
 * Authenticates the SHA-256 hashed per-Agent token and filters tools strictly to
 * the website module permissions & expiration duration configured by the Founder.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  const db = await getDbOrThrow()
  const profile = await resolveActiveProfileByToken(db, token)
  if (!profile) {
    return NextResponse.json(
      { error: 'Token koneksi Agent tidak valid, sudah dicabut, atau kedaluwarsa.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  return handleScopedFounderMcpPost(request, db, profile)
}
