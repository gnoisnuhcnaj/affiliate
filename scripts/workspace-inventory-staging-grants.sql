-- Isolated staging only; assign to a dedicated non-owner login.
BEGIN;
CREATE ROLE affiliate_inventory_staging NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO affiliate_inventory_staging;
GRANT EXECUTE ON FUNCTION public.workspace_bridge_verify(text,text),
  public.workspace_bridge_redeem(text,text,text) TO affiliate_inventory_staging;
GRANT SELECT (id, workspace_id, generation, revoked_at), UPDATE (last_seen_at)
  ON public.workspace_bridges TO affiliate_inventory_staging;
GRANT SELECT ON public.workspace_devices TO affiliate_inventory_staging;
GRANT INSERT (id, workspace_id, bridge_id, serial, name, state, last_seen_at), UPDATE (state, last_seen_at)
  ON public.workspace_devices TO affiliate_inventory_staging;
COMMIT;
