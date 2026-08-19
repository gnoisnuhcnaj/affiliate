import { NextResponse } from 'next/server'

/**
 * Generic error handler for API routes.
 * Wraps async operations and returns consistent JSON errors.
 */
export function handleApiError<T>(
  operation: () => Promise<T>,
  errorHandler?: (error: unknown) => { error: string; status: number }
): Promise<{ ok: T; error?: undefined } | { ok: undefined; error: string }> {
  return operation()
    .then((data) => ({ ok: data, error: undefined }))
    .catch((error: unknown) => {
      if (errorHandler) {
        const { error: msg, status } = errorHandler(error)
        console.error('API Error:', error)
        return new Promise((resolve) => resolve({ ok: undefined, error: msg })) as any
      }
      console.error('API Error:', error)
      return { ok: undefined, error: 'An unexpected error occurred' } as any
    })
}

/**
 * Wrap database operations with proper error handling.
 */
export async function wrapDbOperation<T>(
  operation: (db: unknown) => Promise<T>,
  db: unknown
): Promise<T> {
  try {
    return await operation(db)
  } catch (error) {
    console.error('Database operation failed:', error)
    throw error
  }
}
