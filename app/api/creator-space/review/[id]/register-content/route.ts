import * as legacy from '@/app/api/freelance-review/[id]/register-content/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export const maxDuration = 300

export async function POST(...args: Parameters<typeof legacy.POST>) {
  return canonicalCreatorSpaceResponse(await legacy.POST(...args))
}
