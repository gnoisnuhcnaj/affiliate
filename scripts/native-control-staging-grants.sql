-- Isolated staging ONLY, after migrations 0092-0096. Not a production migration.
-- One dedicated login per pool. Never hand any of these to the connector host.
-- Authority is SELECT-only: it must never write consent/resource rows or read OAuth issuance
-- functions. User/machine pools are deliberately narrower than the inventory runtime role.
BEGIN;

-- Web/user pool: reads grants + IAM/page permission, and writes only its own native rows.
CREATE ROLE affiliate_native_control_user_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public, iam TO affiliate_native_control_user_staging;
GRANT SELECT ON public.workspaces, public.workspace_members, public.team_members,
  iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants,
  iam.organizations, iam.applications TO affiliate_native_control_user_staging;
GRANT SELECT ON public.workspace_bridges, public.workspace_devices TO affiliate_native_control_user_staging;
GRANT SELECT ON public.agent_clients, public.agent_delegations, public.agent_delegation_devices,
  public.agent_access_tokens, public.agent_token_families TO affiliate_native_control_user_staging;
-- Both the native staff page and RFC 7591 dynamic client registration (/api/agent-mcp/native/register)
-- register public PKCE clients on the bound workspace. Column-scoped INSERT only: no UPDATE/DELETE,
-- so an existing client row can never be rewritten, reactivated or deactivated. `active` is listed
-- because an INSERT ... DEFAULT needs privilege on that column; the app never sets it explicitly.
GRANT INSERT (workspace_id, id, name, redirect_uris, active) ON public.agent_clients TO affiliate_native_control_user_staging;
GRANT SELECT, INSERT, UPDATE ON public.native_mobile_sessions, public.native_mobile_jobs,
  public.native_mcp_client_sessions, public.native_operation_consents,
  public.native_operation_requests, public.native_resource_ownerships TO affiliate_native_control_user_staging;
GRANT UPDATE (revoked_at) ON public.native_mcp_client_sessions TO affiliate_native_control_user_staging;
-- Control OAuth consent/token issuance reuses the reviewed engine on this pool. These grants are
-- narrower than the inventory runtime role and never include inventory/business reads.
GRANT SELECT, INSERT ON public.agent_consent_requests, public.agent_authorization_codes,
  public.agent_delegations, public.agent_delegation_devices, public.agent_token_families,
  public.agent_access_tokens, public.agent_refresh_tokens TO affiliate_native_control_user_staging;
GRANT UPDATE (decided_at, decision) ON public.agent_consent_requests TO affiliate_native_control_user_staging;
GRANT UPDATE (revoked_at) ON public.agent_delegations, public.agent_token_families TO affiliate_native_control_user_staging;
GRANT UPDATE (consumed_at) ON public.agent_authorization_codes, public.agent_refresh_tokens TO affiliate_native_control_user_staging;
GRANT SELECT, INSERT, DELETE ON public.agent_pending_authorizations TO affiliate_native_control_user_staging;
GRANT SELECT, INSERT ON public.workspace_settings TO affiliate_native_control_user_staging;
GRANT UPDATE (value) ON public.workspace_settings TO affiliate_native_control_user_staging;
GRANT EXECUTE ON FUNCTION public.agent_credential_context(text,text),
  public.agent_reserve_pending_allocation() TO affiliate_native_control_user_staging;

-- Machine pool: claims/checkpoints/completes jobs and reads the authority needed to authorize.
CREATE ROLE affiliate_native_control_machine_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO affiliate_native_control_machine_staging;
GRANT SELECT(id, workspace_id, generation, revoked_at, credential_hash) ON public.workspace_bridges TO affiliate_native_control_machine_staging;
GRANT SELECT, INSERT, UPDATE ON public.native_mobile_sessions, public.native_mobile_jobs TO affiliate_native_control_machine_staging;
GRANT EXECUTE ON FUNCTION public.workspace_bridge_verify(text,text) TO affiliate_native_control_machine_staging;

-- Authority pool: read-only recheck of user/consent/resource state. No writes, no decryption of
-- session catalogs, no OAuth issuance/lookup functions, no membership in the other roles.
CREATE ROLE affiliate_native_control_authority_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public, iam TO affiliate_native_control_authority_staging;
GRANT SELECT ON public.workspaces, public.workspace_members, public.team_members,
  iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants,
  iam.organizations, iam.applications TO affiliate_native_control_authority_staging;
GRANT SELECT ON public.agent_access_tokens, public.agent_token_families,
  public.agent_delegations, public.agent_delegation_devices, public.agent_clients,
  public.workspace_devices, public.native_mcp_client_sessions,
  public.native_mobile_sessions, public.native_operation_consents,
  public.native_resource_ownerships TO affiliate_native_control_authority_staging;
GRANT SELECT (id, workspace_id, generation, revoked_at) ON public.workspace_bridges TO affiliate_native_control_authority_staging;

COMMIT;
