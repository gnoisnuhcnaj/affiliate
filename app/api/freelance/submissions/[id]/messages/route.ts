import * as handlers from '@/app/api/creator-space/submissions/[id]/messages/route'
import { legacyCreatorSpaceResponse } from '@/lib/creator-space-contract'


export async function GET(...args: Parameters<typeof handlers.GET>) {
  return legacyCreatorSpaceResponse(await handlers.GET(...args))
}
export async function POST(...args: Parameters<typeof handlers.POST>) {
  return legacyCreatorSpaceResponse(await handlers.POST(...args))
}
