-- Reviewed template for the internal inventory candidate after migration 0076.
-- Run only by an authorized migrator during reviewed provisioning, never app startup.
-- No LOGIN or password here; grant this role to a dedicated machine runtime login.
BEGIN;
CREATE ROLE affiliate_internal_inventory_machine NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO affiliate_internal_inventory_machine;
GRANT SELECT (id, organization_id, application_id, active) ON public.workspaces TO affiliate_internal_inventory_machine;
GRANT EXECUTE ON FUNCTION public.workspace_bridge_verify(text,text), public.workspace_bridge_redeem(text,text,text) TO affiliate_internal_inventory_machine;
GRANT SELECT (id,workspace_id,generation,revoked_at), UPDATE(last_seen_at) ON public.workspace_bridges TO affiliate_internal_inventory_machine;
GRANT SELECT ON public.workspace_devices TO affiliate_internal_inventory_machine;
GRANT INSERT(id,workspace_id,bridge_id,serial,name,state,last_seen_at), UPDATE(state,last_seen_at) ON public.workspace_devices TO affiliate_internal_inventory_machine;
-- No OAuth/browser secrets, business data, job/control tables, native parity grants or owner role.
COMMIT;
