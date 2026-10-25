import * as legacy from '@/app/api/freelance-review/route'
import { canonicalCreatorSpaceResponse } from '@/lib/creator-space-contract'

export async function GET(...args: Parameters<typeof legacy.GET>) {
  return canonicalCreatorSpaceResponse(await legacy.GET(...args))
}
