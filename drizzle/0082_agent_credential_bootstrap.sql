-- Narrow credential bootstrap only. Runtime role EXECUTE must be explicitly provisioned after review.
CREATE FUNCTION public.agent_credential_context(p_kind text, p_hash text)
RETURNS TABLE(workspace_id text, delegation_id text, client_id text, identity_id text, issuer text, subject text, staff_id text, application_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH credential AS (
    SELECT a.workspace_id, a.delegation_id FROM public.agent_access_tokens a
      WHERE p_kind = 'access' AND a.token_hash = p_hash
    UNION ALL
    SELECT c.workspace_id, c.delegation_id FROM public.agent_authorization_codes c
      WHERE p_kind = 'code' AND c.code_hash = p_hash
    UNION ALL
    SELECT r.workspace_id, f.delegation_id FROM public.agent_refresh_tokens r
      JOIN public.agent_token_families f ON f.workspace_id = r.workspace_id AND f.id = r.family_id
      WHERE p_kind = 'refresh' AND r.token_hash = p_hash
  )
  SELECT g.workspace_id, g.id, g.client_id, g.identity_id, i.issuer, i.subject, m.staff_id, m.application_id
    FROM credential c
    JOIN public.agent_delegations g ON g.workspace_id = c.workspace_id AND g.id = c.delegation_id
    JOIN iam.principal_mappings m ON m.id = g.mapping_id AND m.identity_id = g.identity_id AND m.realm = 'staff'
    JOIN iam.identities i ON i.id = g.identity_id AND i.realm = 'staff'
    WHERE p_hash ~ '^[a-f0-9]{64}$'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.agent_credential_context(text,text) FROM PUBLIC;
