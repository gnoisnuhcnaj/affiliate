import * as handlers from '@/app/api/creator-space/review/[id]/register-content/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'
export const maxDuration = 300

export async function POST(...args: Parameters<typeof handlers.POST>) {
  return legacyCreatorSpaceResponse(await handlers.POST(...args))
}
