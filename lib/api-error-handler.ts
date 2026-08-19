/**
 * Generic error handler for API routes.
 * Wraps async operations and returns consistent JSON errors.
 */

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
