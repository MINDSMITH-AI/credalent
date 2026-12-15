-- Custom migration (drizzle-kit generate --custom), AIV-P1-406: erase_candidate keeps a client view's member or
-- recommendation that has no candidate id (`<>` against NULL is NULL, which dropped it); IS DISTINCT FROM keeps it.
CREATE OR REPLACE FUNCTION "decisions"."erase_candidate"(p_workspace_id uuid, p_candidate_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n_hire int; n_response int; n_facts int; n_decision int; n_summary int; n_member int; n_share int;
BEGIN
  IF p_workspace_id IS DISTINCT FROM nullif(current_setting('app.workspace_id', true), '')::uuid THEN
    RAISE EXCEPTION 'erase_candidate outside its workspace' USING ERRCODE = '42501';
  END IF;
  DELETE FROM "decisions"."hire" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_hire = ROW_COUNT;
  DELETE FROM "decisions"."client_response" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_response = ROW_COUNT;
  DELETE FROM "decisions"."member_facts" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_facts = ROW_COUNT;
  DELETE FROM "decisions"."decision" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_decision = ROW_COUNT;
  DELETE FROM "decisions"."member_summary" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_summary = ROW_COUNT;
  DELETE FROM "decisions"."pack_member" WHERE workspace_id = p_workspace_id AND candidate_id = p_candidate_id;
  GET DIAGNOSTICS n_member = ROW_COUNT;
  -- A client link's stored view (the client page) drops the person from its members and recommendations.
  UPDATE "decisions"."pack_share" SET view = jsonb_set(
      jsonb_set(view, '{members}', coalesce((
        SELECT jsonb_agg(m) FROM jsonb_array_elements(view -> 'members') m WHERE m ->> 'candidateId' IS DISTINCT FROM p_candidate_id::text
      ), '[]'::jsonb)),
      '{recommended}', coalesce((
        SELECT jsonb_agg(r) FROM jsonb_array_elements(coalesce(view -> 'recommended', '[]'::jsonb)) r
        WHERE r #>> '{}' IS DISTINCT FROM p_candidate_id::text
      ), '[]'::jsonb))
    WHERE workspace_id = p_workspace_id
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(view -> 'members') m WHERE m ->> 'candidateId' = p_candidate_id::text);
  GET DIAGNOSTICS n_share = ROW_COUNT;
  RETURN jsonb_build_object('hire', n_hire, 'client_response', n_response, 'member_facts', n_facts,
    'decision', n_decision, 'member_summary', n_summary, 'pack_member', n_member, 'pack_share', n_share);
END
$$;
