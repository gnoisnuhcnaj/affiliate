import { NextResponse } from 'next/server'
import { requireFreelancer } from '@/lib/freelancer-auth'
import { freelancerBrands } from '@/lib/freelance-submissions'
export async function GET() {
  const gate = await requireFreelancer(); if (!gate.ok) return gate.response
  return NextResponse.json({ brands: await freelancerBrands(gate.db) }, { headers: { 'Cache-Control': 'no-store' } })
}
