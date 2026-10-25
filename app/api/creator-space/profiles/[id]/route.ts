import * as legacy from '@/app/api/freelancers/[id]/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export async function PATCH(...args: Parameters<typeof legacy.PATCH>) {
  return canonicalCreatorSpaceResponse(await legacy.PATCH(...args))
}
