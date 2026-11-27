import * as handlers from '@/app/api/creator-space/submissions/[id]/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'

export const maxDuration = 300


export async function GET(...args: Parameters<typeof handlers.GET>) {
  return legacyCreatorSpaceResponse(await handlers.GET(...args))
}
export async function PATCH(...args: Parameters<typeof handlers.PATCH>) {
  return legacyCreatorSpaceResponse(await handlers.PATCH(...args))
}
