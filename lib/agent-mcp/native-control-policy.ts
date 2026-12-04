import 'server-only'
import { z } from 'zod'
import { agentResource } from '@/lib/agent-auth/contract'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)

/** Explicit native-control release configuration. Disabled unless every value is supplied.
 * Configuration selects one workspace scope; it never grants a user, device or file permission.
 */
export interface NativeControlBinding {
  workspaceId: string
  organizationId: string
  applicationId: string
  origin: string
  /** Inert host identifiers used only to build the resource record; files stay denied. */
  platform: 'win32' | 'posix'
  cwd: string
}

/** Pure environment check, safe for metadata builders: opens no pool and reads no database. */
export function nativeControlConfigured(): boolean {
  return process.env.NATIVE_MCP_CONTROL_ENABLED === 'true'
}

export function getNativeControlBinding(): NativeControlBinding {
  if (!nativeControlConfigured()) throw new Error('Native control is not configured')
  if (process.env.AUTH_PROVIDER !== 'supabase') throw new Error('Native control requires Supabase Auth')
  const configuredOrigin = process.env.AUTH_APP_ORIGIN ?? ''
  const origin = new URL(agentResource(configuredOrigin)).origin
  if (configuredOrigin !== origin) throw new Error('Canonical native control origin required')
  const platform = z.enum(['win32', 'posix']).parse(process.env.NATIVE_MCP_HOST_PLATFORM)
  const cwd = z.string().min(1).max(1024).parse(process.env.NATIVE_MCP_HOST_CWD)
  // The working directory is a server value, never a browser/agent claim. It is only used to
  // normalize file paths, and device-only ownership always stores an empty file list.
  if (!(platform === 'win32' ? /^[A-Za-z]:\\/ : /^\//).test(cwd)) throw new Error('Absolute native host working directory required')
  const workspaceId = id.parse(process.env.NATIVE_MCP_WORKSPACE_ID)
  // resolveWorkspaceContext applies the inventory deployment scope when that release is on, so a
  // different native workspace could never pass a workspace transaction. Fail at configuration
  // time with a precise message instead of at first request.
  if (process.env.INTERNAL_INVENTORY_ENABLED === 'true' && workspaceId !== process.env.INTERNAL_INVENTORY_WORKSPACE_ID) {
    throw new Error('Native control workspace must equal the configured internal inventory workspace')
  }
  return {
    workspaceId,
    organizationId: id.parse(process.env.AUTH_ORGANIZATION_ID),
    applicationId: id.parse(process.env.AUTH_APPLICATION_ID),
    origin, platform, cwd,
  }
}

/** Three distinct restricted logins. There is deliberately no fallback to the inventory or
 * owner connection strings, so native control can never inherit read-only inventory grants.
 * Distinctness is compared on the effective login (scheme/user/host/port/database), not the raw
 * string, so the same role written as differently formatted URLs is still rejected.
 */
export function getNativeControlDatabaseUrls(): { user: string; machine: string; authority: string } {
  const read = (name: string) => {
    const value = process.env[name]?.trim()
    if (!value) throw new Error(`Dedicated native database required: ${name}`)
    let parsed: URL
    try { parsed = new URL(value) } catch { throw new Error(`Invalid native database URL: ${name}`) }
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error(`Dedicated native database required: ${name}`)
    if (!parsed.username || !parsed.hostname) throw new Error(`Native database URL needs a login and host: ${name}`)
    return { url: value, login: effectiveLogin(parsed) }
  }
  const urls = { user: read('NATIVE_MCP_USER_DATABASE_URL'), machine: read('NATIVE_MCP_MACHINE_DATABASE_URL'), authority: read('NATIVE_MCP_AUTHORITY_DATABASE_URL') }
  if (new Set(Object.values(urls).map(entry => entry.login)).size !== 3) throw new Error('Native control requires three distinct database logins')
  for (const reserved of ['AGENT_RUNTIME_DATABASE_URL', 'DATABASE_URL']) {
    const other = process.env[reserved]?.trim()
    if (!other) continue
    try { if (Object.values(urls).some(entry => entry.login === effectiveLogin(new URL(other)))) throw new Error(`Native control may not reuse ${reserved}`) }
    catch (error) { if (error instanceof Error && error.message.includes('may not reuse')) throw error }
  }
  return { user: urls.user.url, machine: urls.machine.url, authority: urls.authority.url }
}

/** Effective login identity: scheme + user + host + port + database. Password is intentionally
 * excluded so a rotated password on the same role is still the same login.
 */
function effectiveLogin(url: URL): string {
  const database = url.pathname.replace(/^\//, '') || 'postgres'
  return `postgresql://${decodeURIComponent(url.username)}@${url.hostname.toLowerCase()}:${url.port || '5432'}/${database}`
}
