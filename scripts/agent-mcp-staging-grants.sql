-- Apply only to an isolated staging database after migration 0085.
-- One-time setup by the staging migrator. These roles cannot log in;
-- provision dedicated staging logins separately and grant one role to each.
BEGIN;
CREATE ROLE affiliate_agent_runtime_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE affiliate_agent_maintenance_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

GRANT USAGE ON SCHEMA public, iam TO affiliate_agent_runtime_staging;
GRANT SELECT ON public.workspaces, public.workspace_members, public.team_members,
  iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants,
  iam.organizations, iam.applications TO affiliate_agent_runtime_staging;
GRANT SELECT ON public.workspace_bridges, public.workspace_devices TO affiliate_agent_runtime_staging;
-- Current durable OAuth rate counters share the RLS-scoped workspace_settings table.
GRANT SELECT, INSERT ON public.workspace_settings TO affiliate_agent_runtime_staging;
GRANT UPDATE (value) ON public.workspace_settings TO affiliate_agent_runtime_staging;

GRANT SELECT, INSERT ON public.agent_clients, public.agent_consent_requests,
  public.agent_delegations, public.agent_delegation_devices,
  public.agent_authorization_codes, public.agent_access_tokens,
  public.agent_token_families, public.agent_refresh_tokens TO affiliate_agent_runtime_staging;
GRANT UPDATE (decided_at, decision) ON public.agent_consent_requests TO affiliate_agent_runtime_staging;
GRANT UPDATE (revoked_at) ON public.agent_delegations, public.agent_token_families TO affiliate_agent_runtime_staging;
GRANT UPDATE (consumed_at) ON public.agent_authorization_codes, public.agent_refresh_tokens TO affiliate_agent_runtime_staging;
GRANT SELECT, INSERT, DELETE ON public.agent_pending_authorizations TO affiliate_agent_runtime_staging;
GRANT EXECUTE ON FUNCTION public.agent_credential_context(text,text),
  public.agent_reserve_pending_allocation() TO affiliate_agent_runtime_staging;

GRANT USAGE ON SCHEMA public TO affiliate_agent_maintenance_staging;
GRANT EXECUTE ON FUNCTION public.agent_prune_pending_authorizations() TO affiliate_agent_maintenance_staging;
COMMIT;
