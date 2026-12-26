import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { handleInternalInventoryMobileFlows } from '@/lib/agent-auth/internal-inventory-mobile-flows'
import { withInternalInventoryRoute } from '@/lib/agent-auth/internal-inventory-runtime'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'

async function handle(request: Request) {
  return withInternalInventoryRoute(async ({ db, binding }) => {
    const jar = await cookies()
    return handleInternalInventoryMobileFlows(
      request,
      db,
      await getDbOrThrow(),
      jar.get(SESSION_COOKIE)?.value,
      binding,
    )
  })
}

export const GET = handle
export const POST = handle
