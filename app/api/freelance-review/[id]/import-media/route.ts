import * as handlers from '@/app/api/creator-space/review/[id]/import-media/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(...args: Parameters<typeof handlers.GET>) {
  return legacyCreatorSpaceResponse(await handlers.GET(...args))
}
export async function POST(...args: Parameters<typeof handlers.POST>) {
  return legacyCreatorSpaceResponse(await handlers.POST(...args))
}
