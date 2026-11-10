import { checkCreatorPortalOrigin } from '@/lib/creator-portal-auth'
import { logoutBrowserSessions } from '@/lib/auth/browser-logout'

export async function POST(request: Request) {
  const denied = checkCreatorPortalOrigin(request)
  if (denied) return denied
  return logoutBrowserSessions()
}
