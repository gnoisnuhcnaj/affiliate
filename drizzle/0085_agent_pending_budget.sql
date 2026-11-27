-- Shared allocation budget, independent of caller-supplied IP or client ID.
CREATE TABLE public.agent_pending_budget (
  singleton boolean PRIMARY KEY CHECK (singleton),
  window_start timestamptz NOT NULL,
  allocations integer NOT NULL CHECK (allocations BETWEEN 1 AND 60)
);
--> statement-breakpoint
REVOKE ALL ON TABLE public.agent_pending_budget FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.agent_reserve_pending_allocation()
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH reservation AS (
    INSERT INTO public.agent_pending_budget AS budget (singleton, window_start, allocations)
    VALUES (true, date_trunc('minute', statement_timestamp()), 1)
    ON CONFLICT (singleton) DO UPDATE
      SET window_start = excluded.window_start,
          allocations = CASE WHEN budget.window_start < excluded.window_start THEN 1 ELSE budget.allocations + 1 END
      WHERE budget.window_start < excluded.window_start
         OR (budget.window_start = excluded.window_start AND budget.allocations < 60)
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM reservation)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.agent_reserve_pending_allocation() FROM PUBLIC;
