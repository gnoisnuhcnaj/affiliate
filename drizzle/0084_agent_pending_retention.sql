-- Grant EXECUTE only to the maintenance worker, never to the OAuth runtime.
CREATE FUNCTION public.agent_prune_pending_authorizations()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH expired AS (
    SELECT p.handle_hash
    FROM public.agent_pending_authorizations p
    WHERE p.expires_at <= to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ORDER BY p.expires_at, p.handle_hash
    LIMIT 500
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM public.agent_pending_authorizations p
    USING expired e WHERE p.handle_hash = e.handle_hash
    RETURNING 1
  )
  SELECT count(*)::integer FROM deleted
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.agent_prune_pending_authorizations() FROM PUBLIC;
