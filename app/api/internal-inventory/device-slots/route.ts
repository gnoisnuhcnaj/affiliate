import { cookies } from 'next/headers'
import { getDbOrThrow } from '@/db'
import { SESSION_COOKIE } from '@/lib/dashboard-auth'
import { handleInternalInventoryDeviceSlots } from '@/lib/agent-auth/internal-inventory-device-slots'
import { withInternalInventoryRoute } from '@/lib/agent-auth/internal-inventory-runtime'

async function handle(request: Request) {
  return withInternalInventoryRoute(async ({ db, binding }) => {
    const jar = await cookies()
    return handleInternalInventoryDeviceSlots(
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
