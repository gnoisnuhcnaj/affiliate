-- Reviewed provisioning TEMPLATE ONLY: do not run on production without C3 approval.
-- Grant this capability role only to the dedicated internal inventory agent login,
-- not the general customer OAuth role or the machine login. Existing agent read grants are required.
-- Uses normal workspace RLS; browser handlers also require fresh Accounts manage permission.
BEGIN;
CREATE ROLE affiliate_internal_inventory_browser NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
-- Drizzle includes DEFAULT for every omitted column in INSERT; PostgreSQL checks all target columns.
GRANT INSERT ON public.workspace_bridges TO affiliate_internal_inventory_browser;
GRANT UPDATE (credential_hash, pairing_hash, pairing_expires_at, revoked_at, generation)
  ON public.workspace_bridges TO affiliate_internal_inventory_browser;
GRANT UPDATE (state, fence) ON public.workspace_devices TO affiliate_internal_inventory_browser;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_device_account_slots TO affiliate_internal_inventory_browser;
GRANT SELECT (workspace_id, device_id, status), UPDATE (status)
  ON public.workspace_device_jobs TO affiliate_internal_inventory_browser;
COMMIT;
