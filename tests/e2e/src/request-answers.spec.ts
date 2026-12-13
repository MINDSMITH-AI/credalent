import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-276, J2 step 4 on "Candidate at a glance" (board S.4): Lukas Schmidt answered the evidence request for three
// competencies: a document now cited as a claim, a document nothing cites yet, and "I cannot share this". The profile
// lists every answer under "Answers to your request"; a hiring owner granted the job sees the statuses but no way to
// the files. A workspace of its own; the request and its answers are the rows the upload page stores.

let recruiter: string;
let owner: string;
let jobId: string;
let lukas: string;
let apiFile: string;
const E2E_ANSWER = 'The suite runs on every pull request';

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `alex+answers-${stamp}@example.com`;
  owner = `huda+answers-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Request answers ${stamp}`);
  const { workspaceId } = made;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const ownerId = await syntheticUser(db, owner);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const { approvedRubric } = createApprovedRubricReads();
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${ownerId}, 'hiring_owner', 'active')`);
      const job = await jobs.createJob(ctx, {
        title: 'Senior QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'Senior QA Automation Engineer, synthetic e2e job for the answers to a request.',
        synthetic: true,
      });
      jobId = job.id;
      await workspaces.grantJobAccess(ctx, { userId: ownerId, jobId });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Keeps the checkout suite green.',
        competencies: [
          competency('End-to-end testing', 50),
          competency('API testing', 30),
          competency('Test strategy', 20),
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      ({ personId: lukas } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Lukas Schmidt',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }));
      const record = async (kind: 'cv' | 'portal_submission', excerpt: string, competencyName: string | null) =>
        (
          await evidence.recordEvidence(ctx, {
            candidateId: lukas,
            source: {
              kind,
              label: kind === 'cv' ? 'CV' : 'Sent for the evidence request',
              url: null,
              blobFileId: null,
              capturedAt: new Date('2026-12-06T08:00:00.000Z'),
              checkedAt: null,
              checkMethod: null,
            },
            items: [
              {
                excerpt,
                excerptSpan: null,
                provenance: 'claim',
                strength: 'supporting',
                limit: 'A claim until a document or a second source supports it.',
                competencies: competencyName ? [{ jobId: job.id, competencyId: idOf(competencyName), level: 2 }] : [],
              },
            ],
            synthetic: true,
          })
        ).sourceId;
      const cvSource = await record('cv', 'Built the end-to-end suite for the checkout flow', 'End-to-end testing');
      const e2eAnswer = await record('portal_submission', E2E_ANSWER, 'End-to-end testing');
      const apiAnswer = await record('portal_submission', 'Contract tests for the payments API', null);
      const [cvItem] = await ctx.tx.execute<{ id: string }>(
        sql`select id from evidence.item where source_id = ${cvSource} limit 1`,
      );
      // The request as the upload page leaves it once answered (AIV-P1-041, AIV-P1-042).
      const [request] = await ctx.tx.execute<{ id: string }>(sql`insert into evidence.request (id, workspace_id,
        candidate_id, job_id, requested_by, status, sent_at, created_at, ingested_at)
        values (gen_random_uuid(), ${workspaceId}, ${lukas}, ${job.id}, ${made.creatorUserId}, 'answered',
        '2026-12-06T08:00:00Z', '2026-12-06T07:55:00Z', '2026-12-06T10:05:00Z') returning id`);
      const requestId = request?.id ?? '';
      apiFile = crypto.randomUUID();
      for (const [name, fileId, interview, sourceId] of [
        ['End-to-end testing', crypto.randomUUID(), false, e2eAnswer],
        ['API testing', apiFile, false, apiAnswer],
        ['Test strategy', null, true, null],
      ] as const) {
        await ctx.tx.execute(sql`insert into evidence.request_item (workspace_id, request_id, competency_id, item_id,
          claim) values (${workspaceId}, ${requestId}, ${idOf(name)}, ${cvItem?.id}, 'Built the end-to-end suite')`);
        await ctx.tx.execute(sql`insert into evidence.request_answer (workspace_id, request_id, competency_id, link,
          file_id, interview, updated_at) values (${workspaceId}, ${requestId}, ${idOf(name)}, null, ${fileId},
          ${interview}, '2026-12-06T10:00:00Z')`);
        if (sourceId)
          await ctx.tx.execute(sql`insert into evidence.portal_submission (workspace_id, request_id, source_id,
            candidate_id, competency_id) values (${workspaceId}, ${requestId}, ${sourceId}, ${lukas}, ${idOf(name)})`);
      }
      await assessment.assessCandidate(ctx, {
        candidateId: lukas,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, lukas, job.id),
      });
      // The Inbox shows a first pass only the worker writes (AIV-P1-020), so it is stored here as the worker would on
      // this result: End-to-end testing rests on his answer, and the line cites it.
      const [answerItem] = await ctx.tx.execute<{ id: string }>(
        sql`select id from evidence.item where source_id = ${e2eAnswer} limit 1`,
      );
      const [result] = await ctx.tx.execute<{ id: string }>(sql`select id from assessment.result
        where candidate_id = ${lukas} and job_id = ${job.id} order by assessed_at desc limit 1`);
      if (!answerItem || !result) throw new Error('The answer or the result was not stored.');
      const mustHaves = rubric.competencies.map((c) => ({
        competencyId: c.id,
        status: c.name === 'End-to-end testing' ? 'claim' : 'none',
        itemIds: c.name === 'End-to-end testing' ? [answerItem.id] : [],
      }));
      const text = `End-to-end testing rests on the answer to the request: ${E2E_ANSWER}.`;
      const start = text.indexOf(E2E_ANSWER);
      const restsOn = {
        source: 'ai',
        text,
        claim: false,
        citations: [{ itemId: answerItem.id, quote: E2E_ANSWER, start, end: start + E2E_ANSWER.length }],
      };
      await ctx.tx
        .execute(sql`insert into assessment.first_pass (result_id, workspace_id, backed, must_haves, next_step,
          rests_on, created_at)
        values (${result.id}, ${workspaceId}, 0, ${JSON.stringify(mustHaves)}::jsonb, 'request_evidence',
          ${JSON.stringify(restsOn)}::jsonb, now())`);
    });
  } finally {
    await db.$client.end();
  }
});

test.describe.configure({ mode: 'serial' });

const answersOf = (page: import('@playwright/test').Page) =>
  page.getByRole('region', { name: 'Answers to your request' });
const rowOf = (page: import('@playwright/test').Page, name: string) =>
  answersOf(page).getByRole('listitem').filter({ hasText: name });

for (const theme of themes) {
  test(`Scenario: The answers block lists every answer with its status, by keyboard, axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: recruiter });
    await page.goto(`/app/candidates/${lukas}?job=${jobId}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(answersOf(page).getByRole('heading', { name: 'Answers to your request' })).toBeVisible();
    await expect(answersOf(page).getByRole('listitem')).toHaveCount(3);
    await expect(rowOf(page, 'End-to-end testing').getByText('Used as evidence')).toBeVisible();
    await expect(rowOf(page, 'API testing').getByText('Not inspected yet')).toBeVisible();
    await expect(rowOf(page, 'Test strategy').getByText(/^I cannot share this/)).toBeVisible();
    // Inspect opens the file through the signed, short-lived file route; the page URL keeps opaque ids only.
    const inspect = rowOf(page, 'API testing').getByRole('link', { name: /^Inspect the answer for API testing/ });
    await expect(inspect).toHaveAttribute('href', `/api/files/${apiFile}/link`);
    // By keyboard: from the cited card's link, Tab reaches Inspect on the same row.
    await rowOf(page, 'End-to-end testing').getByRole('link', { name: 'See End-to-end testing' }).focus();
    await page.keyboard.press('Tab');
    await expect(
      rowOf(page, 'End-to-end testing').getByRole('link', { name: /^Inspect the answer for End-to-end testing/ }),
    ).toBeFocused();
    expect(new URL(page.url()).search).toBe(`?job=${jobId}`);
    await expectAccessible(page);
  });
}

test('Scenario: A hiring owner sees the status, not the file', async ({ page }) => {
  await signIn(page, { email: owner, name: 'Huda Client' });
  await page.goto(`/app/candidates/${lukas}?job=${jobId}`);
  await expect(answersOf(page).getByRole('listitem')).toHaveCount(3);
  await expect(rowOf(page, 'End-to-end testing').getByText('Used as evidence')).toBeVisible();
  await expect(answersOf(page).getByRole('link', { name: /^Inspect/ })).toHaveCount(0);
  await expectAccessible(page);
  // The file route issues her no link: a hiring owner may not download a candidate's file (AGENTS.md 1.9).
  expect((await page.request.get(`/api/files/${apiFile}/link`, { maxRedirects: 0 })).status()).toBe(403);
});

// AIV-P1-276: his row follows the answer instead of asking again, and the line it rests on quotes what his profile shows.
for (const theme of themes) {
  test(`Scenario: The Inbox follows the answer, by keyboard, axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: recruiter });
    await page.goto('/app/inbox');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const row = page
      .getByRole('region', { name: 'New applications, strongest first pass first' })
      .getByRole('listitem')
      .filter({ has: page.getByText('Lukas Schmidt', { exact: true }) });
    await page.getByRole('button', { name: 'Show details for Lukas Schmidt' }).click();
    await expect(row.locator('mark')).toHaveText(`cited evidence ${E2E_ANSWER}`);
    await expect(row.getByRole('link', { name: 'Request evidence' })).toHaveCount(0);
    const review = row.getByRole('link', { name: 'Answered your request: review the answer' });
    await expect(review).toHaveAttribute('href', `/app/candidates/${lukas}?job=${jobId}#answers`);
    // Out of "Needs evidence": nothing there asks him again. The view is offered only while someone is in it
    // (AIV-P1-333), and other specs share the seed, so it may be gone; either way he is not in it.
    const views = page.getByRole('radiogroup', { name: 'Views' });
    const needsEvidence = views.locator('label', { hasText: 'Needs evidence' });
    if ((await needsEvidence.count()) > 0) {
      await needsEvidence.click();
      await expect(row).toHaveCount(0);
      await views.locator('label', { hasText: 'Everyone' }).click();
    }
    await expectAccessible(page);
    await review.focus();
    await page.keyboard.press('Enter');
    await expect(answersOf(page).getByRole('listitem')).toHaveCount(3);
    await expect(answersOf(page)).toBeInViewport();
    const e2e = page.getByRole('article', { name: 'End-to-end testing' });
    await e2e.getByRole('button', { name: 'Show the evidence for End-to-end testing' }).click();
    await expect(e2e.getByText(E2E_ANSWER)).toBeVisible();
  });
}
