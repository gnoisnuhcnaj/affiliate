import { handleMobileUploadJobsRequest } from '@/lib/mobile-upload-runner'

export const dynamic = 'force-dynamic'

/** Bridge-authenticated multi-HP upload job polling, lease renewal, and completion endpoint. */
export async function POST(request: Request) {
  return handleMobileUploadJobsRequest(request)
}
