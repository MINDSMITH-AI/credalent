-- Custom migration (drizzle-kit generate --custom), AIV-P2-245: a company's Activity tab also needs the entries filed
-- under another record's id (an invoice, a subscription, a support request) whose values name the company. So
-- p_target now matches the subject or the `workspaceId` in the values; a record id that is no company's matches its
-- subject only, as before. Everything else is 0021_list_platform_entries. REPLACE keeps the grants.
CREATE OR REPLACE FUNCTION "audit"."list_platform_entries"(
  p_action text, p_actor uuid, p_target uuid, p_from timestamptz, p_to timestamptz, p_after uuid, p_page_size int)
RETURNS TABLE (
  id uuid, occurred_at timestamptz, actor_id uuid, action text, subject_type text, subject_id uuid, note text,
  before jsonb, after jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id, e.occurred_at, e.actor_id, e.action, e.subject_type, e.subject_id, e.note, e.before, e.after
  FROM "audit"."platform_entry" e
  WHERE (p_action IS NULL OR e.action = p_action)
    AND (p_actor IS NULL OR e.actor_id = p_actor)
    AND (p_target IS NULL OR e.subject_id = p_target
      OR e.after ->> 'workspaceId' = p_target::text OR e.before ->> 'workspaceId' = p_target::text)
    AND (p_from IS NULL OR e.occurred_at >= p_from)
    AND (p_to IS NULL OR e.occurred_at < p_to)
    AND (p_after IS NULL OR (e.occurred_at, e.id) <
      (SELECT c.occurred_at, c.id FROM "audit"."platform_entry" c WHERE c.id = p_after))
  ORDER BY e.occurred_at DESC, e.id DESC
  LIMIT least(p_page_size, 50)
$$;
