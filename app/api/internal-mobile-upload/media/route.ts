import { handleMobileUploadMediaRequest } from '@/lib/mobile-upload-media'

export const dynamic = 'force-dynamic'

/** Bridge-authenticated manifest & streaming media download for scheduled Mobile MCP uploads. */
export async function GET(request: Request) {
  return handleMobileUploadMediaRequest(request)
}
