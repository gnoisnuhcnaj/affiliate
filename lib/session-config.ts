/** Shared by Node auth and the WebCrypto proxy; contains no server-only imports. */
export function sessionSecret(): string | null {
  return process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || null
}

export function dashboardAuthMisconfigured(): boolean {
  return process.env.NODE_ENV === 'production' && sessionSecret() === null
}

export const AUTH_CONFIGURATION_ERROR = 'SESSION_SECRET belum dikonfigurasi di server'
