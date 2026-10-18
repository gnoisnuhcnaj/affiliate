import 'server-only'
import type { AuthRealm } from '@/lib/auth/provider'

export type ApplicationScope = { organizationId: string; applicationId: string }
type MembershipBinding = { identityId: string; organizationId: string; active: boolean }
type ApplicationBinding = MembershipBinding & { applicationId: string }

export type StaffAccessSnapshot = {
  identity: { id: string; realm: AuthRealm; active: boolean; state: 'pending' | 'provisioned' | 'uncertain' | 'failed' }
  organization: { id: string; active: boolean }
  application: { id: string; active: boolean }
  membership: MembershipBinding
  grant: ApplicationBinding
  principal: ApplicationBinding & { id: string; type: 'human' | 'agent' }
}

export type StaffApplicationAccess =
  | { status: 'authorized'; context: ApplicationScope & { identityId: string; principalId: string } }
  | { status: 'denied' }
  | { status: 'unavailable' }

type AccessResolver = (scope: ApplicationScope & { identityId: string }) => Promise<readonly StaffAccessSnapshot[]>
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Preparation only. Scope must come from trusted server configuration; identity
 * must come from verified authentication, never a request body. The resolver must
 * read fresh authoritative data and return all matches so duplicates fail closed.
 * This is an app-entry check, not a replacement for local role/page/owner gates.
 */
export function createStaffApplicationAccess(scope: ApplicationScope, resolve: AccessResolver) {
  const { organizationId, applicationId } = scope
  if (!organizationId.trim() || !applicationId.trim()) throw new Error('Konteks aplikasi belum lengkap')

  return async (identity: { identityId: string; realm: AuthRealm }): Promise<StaffApplicationAccess> => {
    const { identityId, realm } = identity
    if (realm !== 'staff' || !UUID_PATTERN.test(identityId)) return { status: 'denied' }
    try {
      const matches = await resolve({ organizationId, applicationId, identityId })
      if (matches.length !== 1) return { status: 'denied' }
      const row = matches[0]
      if (row.identity.id !== identityId || row.identity.realm !== 'staff' || row.identity.active !== true ||
        row.identity.state !== 'provisioned' || row.organization.id !== organizationId || row.organization.active !== true ||
        row.application.id !== applicationId || row.application.active !== true) return { status: 'denied' }

      const { membership, grant, principal } = row
      if (membership.identityId !== identityId || membership.organizationId !== organizationId || membership.active !== true) {
        return { status: 'denied' }
      }
      for (const binding of [grant, principal]) {
        if (binding.identityId !== identityId || binding.organizationId !== organizationId ||
          binding.applicationId !== applicationId || binding.active !== true) return { status: 'denied' }
      }
      if (principal.type !== 'human' || !principal.id.trim()) return { status: 'denied' }
      return { status: 'authorized', context: { identityId, organizationId, applicationId, principalId: principal.id } }
    } catch {
      return { status: 'unavailable' }
    }
  }
}
