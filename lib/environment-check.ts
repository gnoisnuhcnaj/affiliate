/**
 * Environment Check Helpers
 *
 * Utility functions to safely differentiate between local development
 * and production environments. These help prevent accidental data loss
 * or misconfiguration between environments.
 */

/**
 * Check if running in local development mode
 * - DATABASE_URL is NOT set (uses PGlite locally)
 * - NODE_ENV explicitly set to 'development'
 */
export function isDevelopment(): boolean {
  return !process.env.DATABASE_URL || process.env.NODE_ENV === 'development'
}

/**
 * Check if running in production mode
 * - DATABASE_URL IS set (Postgres connection string from openship)
 * - NODE_ENV may be 'production' or undefined
 */
export function isProduction(): boolean {
  return !!process.env.DATABASE_URL && process.env.NODE_ENV !== 'development'
}

/**
 * Assert we are in development environment
 * Throws error if DATABASE_URL is set (which would indicate misconfiguration)
 */
export function assertDevelopment(): void {
  if (!isDevelopment()) {
    const envVars = JSON.stringify({
      DATABASE_URL: process.env.DATABASE_URL ? '[SET]' : '[NOT SET]',
      NODE_ENV: process.env.NODE_ENV,
    })

    throw new Error(
      `Misconfigured: Running in development mode but environment shows ${envVars}. ` +
      `For local development, ensure DATABASE_URL is empty/unset.`
    )
  }
}

/**
 * Assert we are in production environment
 * Throws error if DATABASE_URL is not set (would cause failure anyway)
 */
export function assertProduction(): void {
  if (!isProduction()) {
    const envVars = JSON.stringify({
      DATABASE_URL: process.env.DATABASE_URL ? '[SET]' : '[NOT SET]',
      NODE_ENV: process.env.NODE_ENV,
    })

    throw new Error(
      `Misconfigured: Running in production mode but environment shows ${envVars}. ` +
      `Ensure DATABASE_URL from openship is properly configured.`
    )
  }
}

/**
 * Get environment-specific database path/type
 */
export function getDbType(): 'pglite' | 'postgres' {
  return isDevelopment() ? 'pglite' : 'postgres'
}

/**
 * Safety wrapper for destructive operations
 * Prevents destructive actions in production unless explicitly allowed
 */
export const ALLOW_DESTRUCTIVE_IN_PRODUCTION = false

export function allowDestructiveOperation(operationName: string): void {
  if (isProduction() && !ALLOW_DESTRUCTIVE_IN_PRODUCTION) {
    throw new Error(
      `DANGER: ${operationName} operation detected in production. ` +
      `This has been blocked for safety. ` +
      `If you absolutely must perform this operation, set ALLOW_DESTRUCTIVE_IN_PRODUCTION=true. ` +
      `⚠️ RECOMMENDATION: Instead, perform this action via admin panel or direct DB access.`
    )
  }
}

/**
 * Log with environment context
 */
export function logEnv(message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
  const envLabel = isProduction() ? '[PROD]' : '[DEV]'
  const timestamp = new Date().toISOString()

  switch (level) {
    case 'error':
      console.error(`${timestamp} ${envLabel} ${message}`)
      break
    case 'warn':
      console.warn(`${timestamp} ${envLabel} ${message}`)
      break
    default:
      console.log(`${timestamp} ${envLabel} ${message}`)
  }
}

/**
 * Warn if touching schema/migration files in production-like context
 */
export function warnAboutSchemaChanges(fileName: string): void {
  if (/schema|migration/i.test(fileName)) {
    console.warn(
      `[SCHEMA CHANGES] File ${fileName} contains database schema changes. ` +
      `Remember to run 'pnpm db:generate' after any schema.ts modifications.`
    )
  }
}

/**
 * Development-only helpers
 */
export namespace Dev {
  export function enableMockMode(): void {
    if (!isDevelopment()) {
      throw new Error('Mock mode only available in development')
    }
    process.env.DEV_MOCK_ENABLED = 'true'
  }

  export function isMockEnabled(): boolean {
    return isDevelopment() && process.env.DEV_MOCK_ENABLED === 'true'
  }
}

// Auto-warn on startup about current environment
logEnv(`Environment: ${isProduction() ? 'PRODUCTION' : 'LOCAL DEVELOPMENT'} (${getDbType()})`)
