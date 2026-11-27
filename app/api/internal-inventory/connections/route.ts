import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { withInternalInventoryRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { handleInternalInventoryConnections } from '@/lib/agent-auth/internal-inventory-browser'

async function handle(request: Request) {
  return withInternalInventoryRoute(async ({ db, binding }) => {
    const jar = await cookies()
    return handleInternalInventoryConnections(request, db, await getDbOrThrow(), jar.get(SESSION_COOKIE)?.value, binding)
  })
}
export const GET = handle
export const POST = handle
