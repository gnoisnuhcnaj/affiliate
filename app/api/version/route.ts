import { NextResponse } from 'next/server'
import { connection } from 'next/server'
import { currentServerDeploymentId } from '@/lib/deployment-version'

export async function GET() {
  await connection()
  return NextResponse.json(
    { deploymentId: currentServerDeploymentId() },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, max-age=0, must-revalidate',
      },
    },
  )
}
