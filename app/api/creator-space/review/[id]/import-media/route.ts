import * as legacy from '@/app/api/freelance-review/[id]/import-media/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(...args: Parameters<typeof legacy.GET>) {
  return canonicalCreatorSpaceResponse(await legacy.GET(...args))
}
export async function POST(...args: Parameters<typeof legacy.POST>) {
  return canonicalCreatorSpaceResponse(await legacy.POST(...args))
}
