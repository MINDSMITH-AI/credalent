import { join } from 'node:path';
import { createAiClient, memoryTokenBudget, providerFromEnv } from '@credalent/ai';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createConsumer, limiter } from '@credalent/db/consumer';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews, createSummaryHandlers, SUMMARY_QUEUE } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-115 and AIV-P2-097, a step of J3: an interviewer uploads the call's transcript, Credalent fills the scorecard
// draft from it, and the interviewer submits the scorecard as usual: the one path that scores an interview. This spec
// has a workspace of its own, so the submit moves no score another spec reads: a Senior AI Engineer job with an approved
// scoring guide and one Daniel Novak, who agreed to transcription, assessed from real evidence at 55 with a Round 1
// interview the workspace's creator holds. The e2e run starts no worker, so `analyse` below plays it: it delivers the
// page's own MeetingSummarySubmitted.v1 from the outbox to the worker's real consumer and handler, with the model
// stubbed at the port (ai-fixtures.json). The states of the panel (refused, declined, no consent, a lowering finding,
// read-only for a recruiter) are MeetingSummary.test.tsx, ScorecardClient.test.tsx, modules/interviews' summary tests and
// tests/integration/src/meeting-summary.test.ts.

// A Teams-style WebVTT export of the call (synthetic cast: Lina Panel interviews Daniel Novak).
const TRANSCRIPT = [
  'WEBVTT',
  '',
  '1',
  '00:00:01.000 --> 00:00:04.000',
  '<v Lina Panel>Tell me about the evaluation work on the support bot.</v>',
  '',
  '2',
  '00:00:04.500 --> 00:00:12.000',
  '<v Daniel Novak>I built the set and graded every answer against it.</v>',
  '',
  '3',
  '00:00:12.500 --> 00:00:16.000',
  '<v Lina Panel>Noted: Daniel walked through the 200-question evaluation set he built.</v>',
  '',
].join('\n');
const TRANSCRIPT_TEXT = [
  'Lina Panel: Tell me about the evaluation work on the support bot.',
  'Daniel Novak: I built the set and graded every answer against it.',
  'Lina Panel: Noted: Daniel walked through the 200-question evaluation set he built.',
].join('\n');
const QUOTE = 'walked through the 200-question evaluation set he built';

let creator: string;
let workspaceId: string;
let interview = '';

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+summary-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Summary ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the meeting summary.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          competency('Python service engineering', 55, 4),
          competency('Retrieval and evaluation', 20, 3),
          competency('Cost and reliability', 25, 3),
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Daniel Novak',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      for (const [competencyName, level, kind] of [
        ['Python service engineering', 5, 'repository'],
        ['Retrieval and evaluation', 4, 'cv'],
      ] as const)
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind,
            label: kind === 'cv' ? 'CV' : 'rag-service',
            url: kind === 'cv' ? null : 'https://code.credalent.example/daniel/rag-service',
            blobFileId: null,
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: kind === 'cv' ? null : new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: kind === 'cv' ? null : 'Commit history',
          },
          items: [
            {
              excerpt: kind === 'cv' ? 'raised answer accuracy from 71% to 88%' : 'authored 301 of 340 commits',
              excerptSpan: null,
              provenance: kind === 'cv' ? 'claim' : 'corroborated',
              strength: kind === 'cv' ? 'supporting' : 'strong',
              limit: kind === 'cv' ? 'A claim until a second source supports it.' : 'Shows the code, not its use.',
              competencies: [{ jobId: job.id, competencyId: idOf(competencyName), level }],
            },
          ],
          synthetic: true,
        });
      const snapshot = await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
      });
      if (snapshot.backedScore !== 55)
        throw new Error(`Expected an evidence score of 55, got ${snapshot.backedScore}.`);
      const { interviewId } = await interviews.createInterview(ctx, {
        applicationId,
        round: 1,
        interviewerUserId: made.creatorUserId,
        competencyIds: [idOf('Retrieval and evaluation'), idOf('Cost and reliability')],
      });
      interview = interviewId;
      // AIV-P2-099: Daniel agreed to transcription before the call. Written as AIV-P1-200's page will write it.
      await ctx.tx.execute(sql`insert into interviews.candidate_consents
        (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
        values (gen_random_uuid(), ${workspaceId}, ${interviewId}, true, false, false, 'interview-consent@1', now())`);
    });
  } finally {
    await db.$client.end();
  }
});

/**
 * Plays the worker for the workspace's summaries still to analyse: each MeetingSummarySubmitted.v1 in its outbox goes
 * to the real consumer and `interviews.summary.analyse` handler, with the fake model the dev server uses.
 */
async function analyse() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const consumer = createConsumer({
      slots: limiter(3),
      db,
      queue: SUMMARY_QUEUE,
      handlers: createSummaryHandlers({
        ai: createAiClient({
          provider: providerFromEnv({
            AI_PROVIDER: 'fake',
            APP_ENV: 'local',
            AI_FAKE_FIXTURES: join(import.meta.dirname, '..', 'ai-fixtures.json'),
          }),
          budget: memoryTokenBudget(),
        }),
        ...createApprovedRubricReads(),
        identifiersOf: async (tx, workspace, candidateId) => {
          const person = await readPersonAsSystem(tx, workspace, candidateId);
          return person && { names: [person.displayName], emails: person.emails, phones: person.phones };
        },
        memberName: async () => null,
        scheduler: { schedule: async () => '0', cancel: async () => undefined },
      }),
      now: () => new Date(),
    });
    const events = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string; type: string; payload: unknown; occurred_at: string }>(
        sql`select id, type, payload, occurred_at from interviews.outbox where type = 'MeetingSummarySubmitted.v1'`,
      ),
    );
    for (const event of events) {
      let settled = '';
      await consumer.handle({
        body: {
          id: event.id,
          type: event.type,
          workspaceId,
          payload: event.payload,
          occurredAt: new Date(event.occurred_at).toISOString(),
          correlationId: null,
        },
        deliveryCount: 1,
        complete: async () => void (settled = 'complete'),
        abandon: async () => void (settled = 'abandon'),
        deadLetter: async (reason) => void (settled = `deadLetter: ${reason}`),
      });
      // A summary analysed earlier is skipped by the consumer's inbox and completed all the same.
      expect(settled).toBe('complete');
    }
  } finally {
    await db.$client.end();
  }
}

/** The roles of the interview's stored transcript lines, in order (AIV-P2-099); never a speaker's name. */
async function stored(interviewId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const rows = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ role: string }>(sql`select l.role from interviews.transcript_lines l
        join interviews.transcripts t on t.id = l.transcript_id where t.interview_id = ${interviewId}
        order by l.sequence`),
    );
    return [...rows].map((r) => r.role);
  } finally {
    await db.$client.end();
  }
}

const panel = (page: Page) => page.getByRole('region', { name: 'Meeting summary' });
const proposals = (page: Page) => page.getByRole('region', { name: 'Fill the scorecard from the summary' });
const effect = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Score if you submit now' }).locator('xpath=..');
const card = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
const section = (page: Page, name: RegExp) =>
  page.getByRole('radiogroup', { name: 'Scorecard sections' }).getByText(name).click();

/** Daniel's row on the job's ranking, in a second tab so the interview page keeps its state. */
async function rankedRow(page: Page) {
  const tab = await page.context().newPage();
  await tab.goto('/app/jobs');
  await tab.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const row = tab
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('row')
    .filter({ hasText: 'Daniel Novak' });
  await expect(row).toBeVisible();
  return { tab, row };
}

test('Scenario: upload a transcript, analyse, fill the scorecard and submit it', async ({ page }) => {
  // An analysis, two ranking reads and a submit take 30 s or more on a CI runner: longer than the default.
  test.setTimeout(120_000);
  await signIn(page, { email: creator });
  await page.goto(`/app/interviews/${interview}`);
  // AIV-P1-715: the summary and transcript are the Meeting notes tab.
  await section(page, /^Meeting notes/);

  // Scenario: Uploading a transcript reads it in the browser: the WEBVTT header, cue numbers and timings are gone.
  const chooser = page.waitForEvent('filechooser');
  await panel(page).getByRole('button', { name: 'Upload transcript (.txt, .vtt or .docx)' }).click();
  await (await chooser).setFiles({ name: 'round-1.vtt', mimeType: 'text/vtt', buffer: Buffer.from(TRANSCRIPT) });
  await expect(panel(page).getByRole('textbox', { name: 'Summary or transcript of the interview' })).toHaveValue(
    TRANSCRIPT_TEXT,
  );

  // AIV-P2-099, Scenario: Upload a transcript and name the candidate's speaker.
  await panel(page)
    .getByRole('radiogroup', { name: 'Who is the candidate in this transcript?' })
    .getByRole('radio', { name: 'Daniel Novak' })
    .check();
  await panel(page).getByRole('button', { name: 'Keep and analyse the transcript' }).click();
  // AIV-P2-101: kept, and analysed by line from where it is kept.
  await expect(panel(page).getByText('Transcript kept by speaker. It is deleted after 30 days.')).toBeVisible();
  await expect(panel(page).getByText('Analysing the summary…')).toBeVisible();
  await expect(stored(interview)).resolves.toEqual(['interviewer', 'candidate', 'interviewer']);
  await analyse();
  await expect(proposals(page)).toBeVisible({ timeout: 15_000 });

  // Scenario: Analysing a transcript proposes ratings, with a timed excerpt, and changes nothing.
  await expect(proposals(page).getByText('Retrieval and evaluation: Clearly shown')).toBeVisible();
  await expect(proposals(page).getByText('00:12 ·', { exact: false })).toBeVisible();
  await expect(proposals(page).locator('mark')).toHaveText(`cited evidence ${QUOTE}`);
  const before = await rankedRow(page);
  await expect(before.row).toContainText('55 of 100up to 75 if claims hold');
  await before.tab.close();

  // Scenario: Filling the scorecard writes the draft, and only submitting it scores.
  await proposals(page).getByRole('button', { name: 'Fill the scorecard' }).click();
  await expect(
    panel(page).getByText('The scorecard is filled from the summary. Check each rating and note.'),
  ).toBeVisible();
  await section(page, /^Interview guide/);
  const retrieval = card(page, 'Retrieval and evaluation');
  await expect(retrieval.getByRole('radio', { name: 'Clearly shown' })).toBeChecked();
  await expect(retrieval.getByLabel('What you saw or heard')).toHaveValue(`00:12 · “${QUOTE}”`);
  await expectAccessible(page);

  // The interviewer submits as usual: the preview first, then the unrated competency asks before anything is sent.
  // AIV-P1-716: the preview and submitting are the review stage, after the ratings are in.
  await section(page, /^Review and submit/);
  await expect(effect(page).locator('[aria-live="polite"]')).toHaveText('From 55 to 75 of 100 backed by evidence.');
  await page.getByRole('button', { name: 'Submit scorecard' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: '1 of 2 competencies is not rated, and no recommendation is chosen. Submit anyway?' })
    .getByRole('button', { name: 'Submit anyway' })
    .click();
  await page.getByRole('button', { name: 'Confirm and submit' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Scorecard submitted and logged. Daniel Novak’s assessment has been updated.' }),
  ).toBeVisible();
  // The interview backs the level needed, which is all the claim could add (AIV-P1-271): 75, with no range left.
  await expect((await rankedRow(page)).row).toContainText('75 of 100');
});
