import * as legacy from '@/app/api/freelance/submissions/[id]/messages/read/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export async function POST(...args: Parameters<typeof legacy.POST>) {
  return canonicalCreatorSpaceResponse(await legacy.POST(...args))
}
