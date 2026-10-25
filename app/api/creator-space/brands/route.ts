import { NextResponse } from 'next/server'
import { requireCreatorPortal } from '@/lib/creator-portal-auth'
import { creatorSpaceBrands } from '@/lib/creator-space-submissions'
export async function GET() {
  const gate = await requireCreatorPortal(); if (!gate.ok) return gate.response
  return NextResponse.json({ brands: await creatorSpaceBrands(gate.db) }, { headers: { 'Cache-Control': 'no-store' } })
}
