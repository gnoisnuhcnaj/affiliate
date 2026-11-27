-- Narrow bootstrap seams. PUBLIC execution is revoked; runtime grant is operator-owned.
-- Owner must remain a trusted migration role, never the app runtime role.
CREATE FUNCTION public.workspace_bridge_verify(p_bridge_id text, p_token_hash text)
RETURNS TABLE (bridge_id text, workspace_id text, generation integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT b.id, b.workspace_id, b.generation
  FROM public.workspace_bridges b
  JOIN public.workspaces w ON w.id = b.workspace_id AND w.active
  JOIN iam.organizations o ON o.id = w.organization_id AND o.active
  JOIN iam.applications a ON a.id = w.application_id AND a.active
  WHERE b.id = p_bridge_id AND b.revoked_at IS NULL
    AND p_token_hash ~ '^[0-9a-f]{64}$' AND b.credential_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.workspace_bridge_verify(text, text) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.workspace_bridge_redeem(p_bridge_id text, p_code_hash text, p_new_token_hash text)
RETURNS TABLE (bridge_id text, workspace_id text, generation integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF p_code_hash !~ '^[0-9a-f]{64}$' OR p_new_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('bridge-credential:' || p_bridge_id));
  RETURN QUERY
    UPDATE public.workspace_bridges b
    SET credential_hash = p_new_token_hash, pairing_hash = NULL, pairing_expires_at = NULL,
        last_seen_at = pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM public.workspaces w, iam.organizations o, iam.applications a
    WHERE b.id = p_bridge_id AND b.workspace_id = w.id AND w.active
      AND o.id = w.organization_id AND o.active AND a.id = w.application_id AND a.active
      AND b.revoked_at IS NULL AND b.credential_hash IS NULL
      AND b.pairing_hash = p_code_hash AND b.pairing_expires_at IS NOT NULL
      AND b.pairing_expires_at::timestamptz > pg_catalog.clock_timestamp()
    RETURNING b.id, b.workspace_id, b.generation;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.workspace_bridge_redeem(text, text, text) FROM PUBLIC;
