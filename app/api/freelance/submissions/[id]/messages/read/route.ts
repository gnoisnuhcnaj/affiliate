import * as handlers from '@/app/api/creator-space/submissions/[id]/messages/read/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'


export async function POST(...args: Parameters<typeof handlers.POST>) {
  return legacyCreatorSpaceResponse(await handlers.POST(...args))
}
