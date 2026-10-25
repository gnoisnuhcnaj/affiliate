import * as handlers from '@/app/api/creator-space/brands/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'


export async function GET(...args: Parameters<typeof handlers.GET>) {
  return legacyCreatorSpaceResponse(await handlers.GET(...args))
}
