-- Isolated staging ONLY, after migrations 0092-0095. Not a production migration.
-- Provision a separate server-side login with only this role; never hand it to the connector.
BEGIN;
CREATE ROLE affiliate_native_authority_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public, iam TO affiliate_native_authority_staging;
GRANT SELECT ON public.workspaces, public.workspace_members, public.team_members,
  iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants,
  iam.organizations, iam.applications TO affiliate_native_authority_staging;
GRANT SELECT ON public.agent_access_tokens, public.agent_token_families,
  public.agent_delegations, public.agent_delegation_devices, public.agent_clients,
  public.workspace_devices, public.native_mcp_client_sessions,
  public.native_mobile_sessions, public.native_operation_consents,
  public.native_resource_ownerships TO affiliate_native_authority_staging;
GRANT SELECT (id, workspace_id, generation, revoked_at) ON public.workspace_bridges TO affiliate_native_authority_staging;
-- No writes, session decryption material, legacy business tables, machine bootstrap functions,
-- OAuth issuance/lookup functions, or membership in the runtime/migrator roles.
COMMIT;
