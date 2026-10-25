import * as legacy from '@/app/api/freelance/submissions/[id]/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export async function GET(...args: Parameters<typeof legacy.GET>) {
  return canonicalCreatorSpaceResponse(await legacy.GET(...args))
}
export async function PATCH(...args: Parameters<typeof legacy.PATCH>) {
  return canonicalCreatorSpaceResponse(await legacy.PATCH(...args))
}
