-- The volume of AIV-P1-572: 3 workspaces, 200 jobs and 20,000 applications, with what My desk, Inbox, Candidates and
-- Jobs read about them. Synthetic, set-based and repeatable (ids come from the row number), run as the superuser.
-- replica: no triggers or foreign keys while loading, which is what keeps this to seconds; check constraints still hold.
SET session_replication_role = replica;
-- How many jobs, 100 applications each: 200 unless the session sets seed.jobs first (AIV-P1-574 loads it at half size too).
CREATE FUNCTION pg_temp.jobs() RETURNS int LANGUAGE sql STABLE
  AS $$ SELECT coalesce(nullif(current_setting('seed.jobs', true), ''), '200')::int $$;
-- The same id for the same row each time, with the version and variant digits the app's uuid checks expect.
CREATE FUNCTION pg_temp.id(kind text, n bigint) RETURNS uuid LANGUAGE sql IMMUTABLE
  AS $$ SELECT overlay(overlay(md5(kind || n) PLACING '4' FROM 13) PLACING '8' FROM 17)::uuid $$;

INSERT INTO workspaces.workspace (id, name, company, hiring_focus, synthetic, type)
  SELECT pg_temp.id('workspace', w), 'Agency ' || w, 'Agency ' || w, 'AI', true, 'agency' FROM generate_series(0, 2) w;
INSERT INTO workspaces.directory SELECT id, created_at FROM workspaces.workspace;
-- Each workspace's recruiter (member 0, the test's viewer), an admin, 10 hiring owners and 10 interviewers.
INSERT INTO identity."user" (id, email, display_name)
  SELECT pg_temp.id('user', w * 100 + m), 'member' || w * 100 + m || '@example.com', 'Member ' || w * 100 + m
  FROM generate_series(0, 2) w, generate_series(0, 21) m;
INSERT INTO workspaces.member (workspace_id, user_id, role, status)
  SELECT pg_temp.id('workspace', w), pg_temp.id('user', w * 100 + m),
    CASE WHEN m = 0 THEN 'recruiter' WHEN m = 1 THEN 'admin' WHEN m < 12 THEN 'hiring_owner' ELSE 'interviewer' END, 'active'
  FROM generate_series(0, 2) w, generate_series(0, 21) m;
INSERT INTO workspaces.active_workspace (user_id, workspace_id)
  SELECT pg_temp.id('user', w * 100), pg_temp.id('workspace', w) FROM generate_series(0, 2) w;
INSERT INTO workspaces.client (id, workspace_id, name)
  SELECT pg_temp.id('client', w * 100 + c), pg_temp.id('workspace', w), 'Client ' || c
  FROM generate_series(0, 2) w, generate_series(0, 9) c;

-- A job every few hours, round the workspaces in turn; one in four closed, one in ten still defining its rubric.
CREATE TEMP TABLE j AS
  SELECT n, n % 3 AS w, pg_temp.id('workspace', n % 3) AS workspace_id, pg_temp.id('job', n) AS id,
    n % 4 = 3 AS closed, n % 10 = 0 AS drafting, timestamptz '2026-06-01' + n * interval '6 hours' AS at
  FROM generate_series(0, pg_temp.jobs() - 1) n;
INSERT INTO jobs.job (id, workspace_id, title, job_type, description, client_id, hiring_owner_user_id, stage,
    published, synthetic, created_by, created_at, stage_changed_at, closed_at)
  SELECT id, workspace_id, 'Synthetic role ' || n, 'software_engineering', repeat('What the synthetic role does. ', 50),
    pg_temp.id('client', w * 100 + n % 10), pg_temp.id('user', w * 100 + 2 + n % 10),
    CASE WHEN closed THEN 'closed' WHEN drafting THEN 'defining_rubric' ELSE 'collecting_evidence' END,
    false, true, pg_temp.id('user', w * 100), at, at, CASE WHEN closed THEN at + interval '60 days' END
  FROM j;
-- Version 1 replaced by the approved version 2; a job still drafting has only its draft (or one sent for approval).
INSERT INTO jobs.rubric_version (id, workspace_id, job_id, version, status, success_statement, created_by, created_at,
    approved_by, approved_at, submitted_at)
  SELECT pg_temp.id('rubric' || v, n), workspace_id, id, v,
    CASE WHEN drafting THEN CASE WHEN n % 20 = 0 THEN 'draft' ELSE 'awaiting_approval' END
         WHEN v = 1 THEN 'superseded' ELSE 'approved' END,
    'Ships the synthetic product.', pg_temp.id('user', w * 100), at,
    CASE WHEN NOT drafting THEN pg_temp.id('user', w * 100) END, CASE WHEN NOT drafting THEN at END, at
  FROM j, generate_series(1, 2) v WHERE v = 1 OR NOT drafting;
INSERT INTO jobs.competency (id, workspace_id, rubric_version_id, name, evidence_expected, weight_percent, level_needed,
    type, origin, position)
  SELECT pg_temp.id('competency' || v || c, n), workspace_id, pg_temp.id('rubric' || v, n), 'Competency ' || c,
    'A repository or a work sample', 20, 3, CASE WHEN c < 3 THEN 'mandatory' ELSE 'desirable' END, 'from_description', c
  FROM j, generate_series(1, 2) v, generate_series(0, 4) c WHERE v = 1 OR NOT drafting;

-- 100 applications a job, one person each, arriving interleaved across jobs and workspaces, as real ones do.
CREATE TEMP TABLE a AS
  SELECT g.n, j.w, j.workspace_id, j.id AS job_id, j.n AS job, pg_temp.id('rubric2', j.n) AS rubric_id, j.drafting,
    pg_temp.id('application', g.n) AS id, pg_temp.id('person', g.n) AS person_id, pg_temp.id('cv', g.n) AS cv_id,
    g.n / pg_temp.jobs() AS of_job, timestamptz '2026-08-01' + g.n * interval '10 minutes' AS at
  FROM generate_series(0, pg_temp.jobs() * 100 - 1) g(n) JOIN j ON j.n = g.n % pg_temp.jobs();
INSERT INTO candidates.person (id, workspace_id, display_name, emails, phones, synthetic, created_at)
  SELECT person_id, workspace_id, 'Candidate ' || n, ARRAY['candidate' || n || '@example.com'], '{}', true, at FROM a;
INSERT INTO intake.application (id, workspace_id, person_id, job_id, stage, received_at)
  SELECT id, workspace_id, person_id, job_id,
    CASE WHEN drafting OR of_job < 20 THEN 'new' WHEN of_job < 40 THEN 'first_pass_done' WHEN of_job < 80 THEN 'assessing'
         WHEN of_job < 95 THEN 'interview' ELSE 'not_advanced' END, at
  FROM a;
-- One arrival each, and one in ten arrived twice.
INSERT INTO intake.application_source (id, workspace_id, application_id, source, received_at, file_ids, links)
  SELECT pg_temp.id('arrival' || again, n), workspace_id, id, CASE again WHEN 0 THEN 'careers_page' ELSE 'linkedin' END,
    at + again * interval '1 day', ARRAY[pg_temp.id('file', n)], '{}'
  FROM a, generate_series(0, 1) again WHERE again = 0 OR n % 10 = 0;
INSERT INTO files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path, uploaded_by, created_at)
  SELECT pg_temp.id('file', n), workspace_id, 'cv', 'application/pdf', 200000, 'clean', 'synthetic/' || n,
    pg_temp.id('user', w * 100), at
  FROM a;
INSERT INTO evidence.source (id, workspace_id, candidate_id, kind, label, blob_file_id, captured_at, synthetic, created_at)
  SELECT cv_id, workspace_id, person_id, 'cv', 'cv.pdf', pg_temp.id('file', n), at, true, at FROM a;
INSERT INTO evidence.cv_parse (workspace_id, source_id, candidate_id, status, requested_at)
  SELECT workspace_id, cv_id, person_id, CASE WHEN n % 50 = 0 THEN 'unreadable' ELSE 'parsed' END, at FROM a;
-- One person in three gave a repository, and one in 100 was merged into an earlier applicant of the workspace.
INSERT INTO evidence.source (id, workspace_id, candidate_id, kind, label, url, captured_at, synthetic, created_at)
  SELECT pg_temp.id('repository', n), workspace_id, person_id, 'repository', 'Repository',
    'https://code.credalent.example/' || n, at, true, at
  FROM a WHERE of_job % 3 = 0;
INSERT INTO evidence.repository_read (workspace_id, source_id, candidate_id, emails, status, url)
  SELECT workspace_id, pg_temp.id('repository', n), person_id, '{}', 'not_accessible', 'https://code.credalent.example/' || n
  FROM a WHERE of_job % 3 = 0;
INSERT INTO candidates.merge (id, workspace_id, survivor_id, merged_id, reason, automatic, merged_at, undo_until, moved)
  SELECT pg_temp.id('merge', n), workspace_id, pg_temp.id('person', n - 3 * pg_temp.jobs()), person_id, 'Same email', true, at, at, '{}'
  FROM a WHERE of_job = 50;
UPDATE candidates.person p SET merged_into_id = survivor_id FROM candidates.merge m WHERE m.merged_id = p.id;

-- Everyone past `new` is assessed on the approved rubric, half of them twice, and the first result has a first pass.
INSERT INTO assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id, backed_score, upper_bound,
    meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
  SELECT pg_temp.id('result' || again, n), workspace_id, person_id, job_id, rubric_id, 20 + n % 60, 80, 2, 5, '[]', 'Medium',
    (SELECT jsonb_agg(jsonb_build_object('competencyId', pg_temp.id('competency2' || c, job), 'weightPercent', 20,
       'levelNeeded', 3, 'mandatory', c < 3, 'verifiedLevel', 0, 'claimedLevel', 3,
       'proven', jsonb_build_object('level', 2, 'itemIds', jsonb_build_array(pg_temp.id('item' || c, n))),
       'claimItemIds', jsonb_build_array(pg_temp.id('claim' || c, n)))) FROM generate_series(0, 4) c),
    at + again * interval '2 days'
  FROM a, generate_series(0, 1) again WHERE NOT drafting AND of_job >= 20 AND (again = 0 OR n % 2 = 0);
INSERT INTO assessment.first_pass (result_id, workspace_id, backed, must_haves, next_step, rests_on, created_at)
  SELECT pg_temp.id('result0', n), workspace_id, n % 4,
    (SELECT jsonb_agg(jsonb_build_object('competencyId', pg_temp.id('competency2' || c, job), 'status',
       CASE WHEN c < n % 4 THEN 'backed' ELSE 'claim' END, 'itemIds', jsonb_build_array(pg_temp.id('item' || c, n))))
     FROM generate_series(0, 2) c),
    'assess_fully', '{"source": "cv_only"}', at
  FROM a WHERE NOT drafting AND of_job >= 20;
-- What they were assessed on: one mapping each, with two items it made; and the CV's own line, which every job can use.
INSERT INTO evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes,
    created_at)
  SELECT pg_temp.id('mapping', n), workspace_id, person_id, job_id, rubric_id, 'synthetic', 'synthetic', '[]', at
  FROM a WHERE NOT drafting AND of_job >= 20;
INSERT INTO evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance, strength, limit_statement,
    synthetic, created_at, mapping_id)
  SELECT pg_temp.id('item' || c, n), workspace_id, cv_id, person_id, repeat('A synthetic line of work. ', 4), 'submitted',
    'medium', 'From the CV only', true, at, CASE WHEN c < 2 THEN pg_temp.id('mapping', n) END
  FROM a, generate_series(0, 2) c WHERE NOT drafting AND of_job >= 20;
INSERT INTO evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
  SELECT workspace_id, pg_temp.id('item' || c, n), job_id, pg_temp.id('competency2' || c, job), 2
  FROM a, generate_series(0, 1) c WHERE NOT drafting AND of_job >= 20;
INSERT INTO evidence.mapping_failure (workspace_id, candidate_id, job_id, failed_at, reason)
  SELECT workspace_id, person_id, job_id, at, 'failed' FROM a WHERE of_job = 10;

-- Interviews: the 15 of each job at the interview stage. All held on a closed job; on an open one a third is still to
-- schedule, a third booked and a third held. Each held one changed a score.
CREATE TEMP TABLE i AS
  SELECT *, pg_temp.id('interview', n) AS interview_id,
    CASE WHEN job % 4 = 3 THEN 'completed' ELSE (ARRAY['to_schedule', 'scheduled', 'completed'])[1 + of_job % 3] END
      AS status
  FROM a WHERE NOT drafting AND of_job BETWEEN 80 AND 94;
INSERT INTO interviews.interview (id, workspace_id, application_id, job_id, candidate_id, round, interviewer_user_id,
    scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
  SELECT interview_id, workspace_id, id, job_id, person_id, 1,
    -- One interview in 60 is the viewer's own, so My desk has scorecards to name.
    pg_temp.id('user', w * 100 + CASE WHEN n / 3 % 20 = 0 THEN 0 ELSE 12 + n % 10 END),
    CASE WHEN status <> 'to_schedule' THEN at + interval '30 days' END, status, rubric_id,
    ARRAY[pg_temp.id('competency20', job)], pg_temp.id('user', w * 100), at
  FROM i;
INSERT INTO assessment.interview_change (id, workspace_id, candidate_id, job_id, result_id, competency_id, source_id,
    rating, level, item_ids, reason, applied_by, applied_at, idempotency_key, preview_id)
  SELECT pg_temp.id('change', n), workspace_id, person_id, job_id, pg_temp.id('result0', n),
    pg_temp.id('competency20', job), interview_id, 'clearly_shown', 3, '[]', 'Shown in the interview',
    pg_temp.id('user', w * 100), at + interval '31 days', pg_temp.id('change', n), 'synthetic'
  FROM i WHERE status = 'completed';
INSERT INTO interviews.time_offers (id, interview_id, workspace_id, interviewer_user_id, times, token_hash, channel,
    offered_by, created_at, expires_at, picked_at)
  SELECT pg_temp.id('offer', n), interview_id, workspace_id, pg_temp.id('user', w * 100 + 12),
    ARRAY[at + interval '30 days'], md5('offer' || n) || md5('token' || n), 'email', pg_temp.id('user', w * 100), at,
    at + interval '7 days', CASE WHEN n % 2 = 0 THEN at + interval '1 day' END
  FROM i WHERE status <> 'completed';

-- Evidence requests: one application in five, most of them closed; in each job two are sent (some not delivered), one is
-- opened and one is answered, with a document and a link read. Those wait on My desk.
CREATE TEMP TABLE r AS
  SELECT *, pg_temp.id('request', n) AS request_id,
    (ARRAY['sent', 'sent', 'opened', 'answered'])[1 + of_job / 5] AS open_status
  FROM a WHERE of_job % 5 = 0;
INSERT INTO evidence.request (id, workspace_id, candidate_id, job_id, requested_by, message, status, sent_at, created_at,
    ingested_at, delivery_failed_at, delivery_failure)
  SELECT request_id, workspace_id, person_id, job_id, pg_temp.id('user', w * 100), repeat('Please show your work. ', 20),
    coalesce(open_status, 'closed'), at, at,
    CASE WHEN coalesce(open_status, 'answered') = 'answered' THEN at + interval '3 days' END,
    CASE WHEN of_job = 5 AND job % 10 = 1 THEN at + interval '1 hour' END,
    CASE WHEN of_job = 5 AND job % 10 = 1 THEN 'bounced' END
  FROM r;
INSERT INTO evidence.request_item (workspace_id, request_id, competency_id, claim, kind)
  SELECT workspace_id, request_id, pg_temp.id('competency2' || c, job), '', 'ask' FROM r, generate_series(0, 1) c;
CREATE TEMP TABLE s AS
  SELECT r.*, c, pg_temp.id('submitted' || c, n) AS source_id, pg_temp.id('competency2' || c, job) AS competency_id
  FROM r, generate_series(0, 1) c WHERE coalesce(open_status, 'answered') = 'answered';
INSERT INTO evidence.request_answer (workspace_id, request_id, competency_id, link, file_id, interview, updated_at)
  SELECT workspace_id, request_id, competency_id, CASE c WHEN 1 THEN 'https://work.credalent.example/' || n END,
    CASE c WHEN 0 THEN source_id END, false, at FROM s;
INSERT INTO evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
  SELECT source_id, workspace_id, person_id, 'portal_submission', 'Submitted work', at, true, at FROM s;
-- The portal's uploads are the request's own files; the malware scan refused one in ten.
INSERT INTO files.file (id, workspace_id, purpose, content_type, size_bytes, status, blob_path, uploaded_by, created_at)
  SELECT source_id, workspace_id, 'portal', 'application/pdf', 200000, CASE WHEN n % 10 = 1 THEN 'infected' ELSE 'clean' END,
    'synthetic/' || source_id, request_id, at
  FROM s WHERE c = 0;
INSERT INTO evidence.portal_submission (workspace_id, request_id, source_id, candidate_id, competency_id)
  SELECT workspace_id, request_id, source_id, person_id, competency_id FROM s;
INSERT INTO evidence.document_read (workspace_id, source_id, candidate_id, status)
  SELECT workspace_id, source_id, person_id, 'read' FROM s WHERE c = 0;
INSERT INTO evidence.link_read (workspace_id, source_id, candidate_id, url, status)
  SELECT workspace_id, source_id, person_id, 'https://work.credalent.example/' || n, 'read' FROM s WHERE c = 1;

-- Two shortlists a job, five people in each, each shared with the client once; half are decided.
CREATE TEMP TABLE p AS
  SELECT j.*, k, pg_temp.id('pack' || k, n) AS pack_id FROM j, generate_series(0, 1) k WHERE NOT drafting;
INSERT INTO decisions.pack (id, workspace_id, job_id, rubric_version_id, name, prepared_by, prepared_at, status, synthetic)
  SELECT pack_id, workspace_id, id, pg_temp.id('rubric2', n), 'Shortlist ' || k, pg_temp.id('user', w * 100),
    at + (70 + k) * interval '1 day', CASE k WHEN 0 THEN 'decided' ELSE 'ready' END, true
  FROM p;
INSERT INTO decisions.pack_member (workspace_id, pack_id, candidate_id, assessment_id, backed_score, upper_bound, position)
  SELECT workspace_id, pack_id, pg_temp.id('person', n + pg_temp.jobs() * (80 + m)), pg_temp.id('result0', n + pg_temp.jobs() * (80 + m)), 60, 80, m
  FROM p, generate_series(0, 4) m;
INSERT INTO decisions.pack_share (id, workspace_id, pack_id, token_hash, client_name, client_email, view, shared_by,
    shared_at, expires_at, responded_at)
  SELECT pg_temp.id('share' || k, n), workspace_id, pack_id, md5('share' || k || n) || md5('token' || k || n),
    'Client ' || n % 10, 'client' || n % 10 || '@example.com', '{}', pg_temp.id('user', w * 100), at + interval '72 days',
    at + interval '800 days', CASE k WHEN 0 THEN at + interval '75 days' END
  FROM p WHERE k = 0 OR n % 2 = 0;

-- Insights' read models of the same interviews, packs and decisions (My desk's "interviews per hire").
INSERT INTO insights.interview (workspace_id, interview_id, job_id, completed_at, application_id, by_hiring_owner)
  SELECT workspace_id, interview_id, job_id, CASE WHEN status = 'completed' THEN at + interval '31 days' END, id, false FROM i;
INSERT INTO insights.pack SELECT workspace_id, pack_id, id, at + interval '70 days' FROM p;
INSERT INTO insights.shortlist_decision (workspace_id, pack_id, candidate_id, job_id, accepted, decided_at, has_hiring_owner)
  SELECT workspace_id, pack_id, pg_temp.id('person', n + pg_temp.jobs() * (80 + m)), id, m < 3, at + interval '75 days', true
  FROM p, generate_series(0, 4) m WHERE k = 0;
INSERT INTO insights.hire SELECT workspace_id, pg_temp.id('application', n + pg_temp.jobs() * 80), id, at + interval '90 days'
  FROM j WHERE closed AND NOT drafting;

-- AIV-P1-574: cases the volume lacks, in a few of the first workspace's jobs, so a batched read that mixes up jobs or
-- drops a filter changes a figure. A merged applicant's arrivals are their survivor's, as a real merge moves them.
UPDATE intake.application_source s SET application_id = pg_temp.id('application', n - 3 * pg_temp.jobs())
  FROM a WHERE of_job = 50 AND s.application_id = a.id;
-- Job 6's applicants 8 to 12 and an assessed one (25) also apply to job 9: one whose mapping failed on job 6 only (10),
-- and one whose run for job 9 linked nothing (25), though an item of their job 6 run names job 9.
CREATE TEMP TABLE twice AS SELECT * FROM a WHERE job = 6 AND (of_job BETWEEN 8 AND 12 OR of_job = 25);
INSERT INTO intake.application (id, workspace_id, person_id, job_id, stage, received_at)
  SELECT pg_temp.id('second', n), workspace_id, person_id, pg_temp.id('job', 9), 'new', at + interval '1 day' FROM twice;
INSERT INTO intake.application_source (id, workspace_id, application_id, source, received_at, file_ids, links)
  SELECT pg_temp.id('second arrival', n), workspace_id, pg_temp.id('second', n), 'email', at + interval '1 day', '{}', '{}'
  FROM twice;
INSERT INTO evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes,
    created_at)
  SELECT pg_temp.id('second mapping', n), workspace_id, person_id, pg_temp.id('job', 9), pg_temp.id('rubric2', 9),
    'synthetic', 'synthetic', '[]', at + interval '1 day' FROM twice WHERE of_job = 25;
INSERT INTO evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
  SELECT workspace_id, pg_temp.id('item0', n), pg_temp.id('job', 9), pg_temp.id('competency20', 9), 2
  FROM twice WHERE of_job = 25;
-- Two archived people of job 12, a new applicant and an assessed one; and one removed from it after their assessment.
UPDATE candidates.person p SET archived_at = at, archived_by = pg_temp.id('user', 0), archive_reason = 'Synthetic'
  FROM a WHERE p.id = person_id AND job = 12 AND of_job IN (3, 45);
UPDATE intake.application SET stage = 'removed', removed_from_stage = 'assessing', removed_by = pg_temp.id('user', 0),
    removed_at = at, removal_reason = 'not_suitable'
  FROM a WHERE application.id = a.id AND job = 12 AND of_job = 60;
-- Job 18's newest results cite the interview that set a level, and one applicant of job 24 withdrew before their interview.
UPDATE assessment.result r
  SET competencies = jsonb_set(competencies, '{0,proven}', jsonb_build_object('level', 3, 'itemIds', jsonb_build_array(interview_id)))
  FROM i WHERE r.candidate_id = person_id AND r.job_id = i.job_id AND job = 18 AND status = 'completed';
UPDATE intake.application SET stage = 'withdrawn' FROM a WHERE application.id = a.id AND job = 24 AND of_job = 90;
-- Job 18's round is complete and no shortlist of it decided; job 21's second shortlist, not sent, has someone the first
-- one lacks.
UPDATE interviews.interview SET status = 'completed', scheduled_at = '2026-12-01' WHERE job_id = pg_temp.id('job', 18);
UPDATE decisions.pack SET status = 'ready' WHERE job_id = pg_temp.id('job', 18);
INSERT INTO decisions.pack_member (workspace_id, pack_id, candidate_id, assessment_id, backed_score, upper_bound, position)
  SELECT workspace_id, pg_temp.id('pack1', job), person_id, pg_temp.id('result0', n), 60, 80, 5
  FROM a WHERE job = 21 AND of_job = 70;
-- Offers still open on jobs 6, 12, 24 and 36, for times spread over the interviewer's bookings; one was not delivered, and
-- one interview already has another interviewer's draft. The interviewer holds one interview in each job the test grants
-- them: jobs 6 and 12, and the first workspace's of client 4.
UPDATE interviews.time_offers o SET expires_at = '2027-01-20', times = ARRAY[timestamptz '2027-01-05' + i.of_job * interval '1 hour']
  FROM i WHERE o.interview_id = i.interview_id AND job IN (6, 12, 24, 36) AND status = 'to_schedule';
UPDATE interviews.interview v SET scheduled_at = '2027-01-08 12:00', interviewer_user_id = pg_temp.id('user', 12)
  FROM i WHERE v.id = i.interview_id AND (job IN (6, 12) OR w = 0 AND job % 10 = 4) AND of_job = 82;
UPDATE interviews.time_offers SET undelivered_at = '2026-12-10'
  FROM i WHERE time_offers.interview_id = i.interview_id AND job = 12 AND of_job = 90;
INSERT INTO interviews.scorecard_drafts (interview_id, workspace_id, competencies, updated_by, updated_at)
  SELECT interview_id, workspace_id, '[]', pg_temp.id('user', 13), at FROM i WHERE job = 12 AND of_job = 87;
-- An undelivered request to someone with no address of their own, but one on a record merged into theirs.
UPDATE candidates.person p SET emails = '{}' FROM a WHERE p.id = person_id AND job = 21 AND of_job = 5;
INSERT INTO candidates.merge (id, workspace_id, survivor_id, merged_id, reason, automatic, merged_at, undo_until, moved)
  SELECT pg_temp.id('merge', n), workspace_id, pg_temp.id('person', n - 2 * pg_temp.jobs()), person_id, 'Same phone', true, at,
    at, '{}' FROM a WHERE job = 21 AND of_job = 7;
UPDATE candidates.person p SET merged_into_id = survivor_id
  FROM candidates.merge m, a WHERE m.merged_id = p.id AND p.id = person_id AND job = 21 AND of_job = 7;

RESET session_replication_role;
