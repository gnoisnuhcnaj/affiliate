import * as handlers from '@/app/api/creator-space/review/[id]/payment/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'


export async function POST(...args: Parameters<typeof handlers.POST>) {
  return legacyCreatorSpaceResponse(await handlers.POST(...args))
}
