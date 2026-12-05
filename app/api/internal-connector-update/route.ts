import { handleInternalConnectorUpdateRequest } from '@/lib/connector-auto-update-server'

export const dynamic = 'force-dynamic'

/** Bridge-authenticated Windows Connector auto-update metadata & verified bundle endpoint. */
export async function GET(request: Request) {
  return handleInternalConnectorUpdateRequest(request)
}
