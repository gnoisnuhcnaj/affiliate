import { NextResponse } from 'next/server'
import { getDb } from '@/db'
import { eq } from 'drizzle-orm'
import { accounts } from '@/db/schema'

/**
 * Middleware to verify user is authenticated via session or API key.
 * This is a placeholder - you'll need to implement actual auth based on your needs.
 */
export async function requireAuth(request: Request): Promise<boolean> {
  // TODO: Implement proper auth (session cookie, JWT, etc.)
  // For now, this returns false to demonstrate where auth should be
  const authHeader = request.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.substring(7)
    // TODO: Validate token against your auth system
    return true
  }
  return false
}

/**
 * Check if the authenticated user has permission for admin operations.
 */
export async function requireAdmin(request: Request): Promise<boolean> {
  if (!(await requireAuth(request))) return false

  const db = await getDb()
  const authHeader = request.headers.get('authorization')

  // TODO: Extract user ID from token and check admin role
  // For demo purposes, we'll just accept any auth header
  if (authHeader?.startsWith('Bearer admin_')) {
    return true
  }

  return false
}

/**
 * Wrap route handlers with automatic error handling and auth.
 */
export function withAuthAndErrorHandling<T>(
  handler: (request: Request) => Promise<T>,
  requiresAuth: boolean = true
) {
  return async (request: Request): Promise<NextResponse> => {
    try {
      if (requiresAuth) {
        const isAuthenticated = await requireAuth(request)
        if (!isAuthenticated) {
          return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }
      }

      const result = await handler(request)
      return NextResponse.json(result)
    } catch (error) {
      console.error('API Error:', error)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
  }
}
