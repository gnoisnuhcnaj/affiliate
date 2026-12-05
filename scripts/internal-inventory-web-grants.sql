-- Operator-reviewed provisioning only; NEVER run automatically at app startup.
-- No LOGIN, password, registry writes, IAM changes or feature activation.
-- Existing role name is a conflict, not permission to adopt another role.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
CREATE ROLE affiliate_inventory_web NOSUPERUSER NOBYPASSRLS NOLOGIN NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA public, iam TO affiliate_inventory_web;
-- resolveWorkspaceContext and requireWorkspacePermission use fresh identity/member reads.
GRANT SELECT ON public.workspaces, public.workspace_members, public.team_members,
  iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants,
  iam.organizations, iam.applications TO affiliate_inventory_web;
GRANT SELECT, INSERT ON public.workspace_bridges TO affiliate_inventory_web;
GRANT UPDATE (credential_hash, pairing_hash, pairing_expires_at, revoked_at, generation)
  ON public.workspace_bridges TO affiliate_inventory_web;
GRANT SELECT ON public.workspace_devices TO affiliate_inventory_web;
GRANT UPDATE (state, fence) ON public.workspace_devices TO affiliate_inventory_web;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_device_account_slots TO affiliate_inventory_web;
GRANT SELECT (workspace_id, device_id, status), UPDATE (status)
  ON public.workspace_device_jobs TO affiliate_inventory_web;
-- reserveAgentAttempt stores the durable pairing budget here; RLS remains enabled.
GRANT SELECT, INSERT ON public.workspace_settings TO affiliate_inventory_web;
GRANT UPDATE (value) ON public.workspace_settings TO affiliate_inventory_web;
COMMIT;
