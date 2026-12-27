-- Custom migration (drizzle-kit generate --custom), AIV-P2-230: every workspace's facts for the operator bell, in one
-- call instead of two round trips per workspace (300 workspaces: see modules/workspaces/README.md). It runs as its CALLER
-- (SECURITY INVOKER), so the unchanged tenant policy still applies: the loop moves the transaction into each listed
-- workspace's scope in turn, exactly as withWorkspace does, and puts the caller's scope back at the end.
CREATE FUNCTION "workspaces"."list_bell_facts"()
RETURNS TABLE (id uuid, name text, status text, created_at timestamptz, trial_ends_on date)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  own text := coalesce(current_setting('app.workspace_id', true), '');
  listed uuid;
BEGIN
  FOR listed IN SELECT d.workspace_id FROM "workspaces"."directory" d ORDER BY d.created_at, d.workspace_id LOOP
    PERFORM set_config('app.workspace_id', listed::text, true);
    RETURN QUERY SELECT w.id, w.name, w.status, w.created_at, w.trial_ends_on
      FROM "workspaces"."workspace" w WHERE w.id = listed;
  END LOOP;
  PERFORM set_config('app.workspace_id', own, true);
END
$$;
--> statement-breakpoint
-- Functions are executable by PUBLIC by default; only the app role may call this one.
REVOKE ALL ON FUNCTION "workspaces"."list_bell_facts"() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "workspaces"."list_bell_facts"() TO aivera_app;
