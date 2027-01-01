import { createHash, randomBytes } from 'node:crypto';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P2-111 and AIV-P2-116, J2: Maria Santos's CV links the GitHub profile maria-credalent-example, whose qa-suite has
// all 8 commits hers but is capped at Medium until the account is proven. The recruiter asks; she signs in with GitHub
// (played by mock-oidc.ts) on the upload page; the recruiter sees the proof and records a reference.
// A workspace of its own. The repository read is written as the worker would measure it (repository-read.test.ts
// proves the worker); the link's token is set here, since the email that carries it is not delivered in e2e. Serial.
test.describe.configure({ mode: 'serial' });

const MARIA = 'Maria Santos';
// AIV-P1-466: nothing is linked to either competency, so the request asks for each first; the login is item 3.
const INTERVIEW = 'I cannot share this. I would rather walk through it in the interview.';
/** Answers each competency ask with "walk through it in the interview", so only the login decides the send. */
const answerAsks = async (page: Page) => {
  for (const box of await page.getByRole('checkbox', { name: INTERVIEW }).all()) await box.check();
};
let creator: string;
let creatorUserId: string;
let workspaceId: string;
let jobId: string;
let personId: string;
let sourceId: string;
const token = randomBytes(32).toString('base64url');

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
  creator = `ap+login-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Login ${stamp}`);
  workspaceId = made.workspaceId;
  creatorUserId = made.creatorUserId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'QA Automation Engineer, synthetic e2e job for the GitHub account request.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable test suites.',
        competencies: [competency('Test automation', 60), competency('Performance testing', 40)],
      });
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      ({ personId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: MARIA,
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }));
      await ctx.tx.execute(
        sql`update candidates.person set emails = array['maria.santos@example.com'] where id = ${personId}`,
      );
      ({ sourceId } = await evidence.requestRepositoryRead(ctx, {
        candidateId: personId,
        url: 'https://github.com/maria-credalent-example/qa-suite',
        githubLogin: null,
        emails: ['maria.santos@example.com'],
        synthetic: true,
        via: 'cv_profile',
      }));
      await ctx.tx.execute(sql`update evidence.repository_read set status = 'read', total_commits = 8,
        authored_commits = 8, login_matched = true, generated_only_commits = 0, generated_checked = 8, commits_truncated = false
        where source_id = ${sourceId}`);
      await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
      });
    });
  } finally {
    await db.$client.end();
  }
});

/** Maria's request as stored: status, the proven login, the source it asks about, and the read's own login. */
const stored = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [row] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string; status: string; login: string | null; source: string | null; readLogin: string | null }>(
        sql`select r.id, r.status, r.confirmed_login as login, r.login_source_id as source,
          (select github_login from evidence.repository_read where source_id = r.login_source_id) as "readLogin"
          from evidence.request r where r.candidate_id = ${personId} and r.status <> 'closed'`,
      ),
    );
    return row;
  } finally {
    await db.$client.end();
  }
};

async function signedIn(page: Page, path: string) {
  await signIn(page, { email: creator });
  await page.goto(path);
}

test('Scenario: The ask is previewed, and nothing is sent until the person sends it (keyboard, axe)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signedIn(page, `/app/candidates/${personId}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: MARIA })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Request evidence', exact: true }).focus();
  await page.keyboard.press('Enter');
  const preview = page.getByRole('dialog', { name: `Preview: evidence request to ${MARIA}` });
  await expect(preview.getByRole('listitem').filter({ hasText: 'Prove your GitHub account' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(preview.getByRole('textbox', { name: 'Message' })).toHaveValue(
    /sign in with GitHub to prove your account/,
  );
  await expectAccessible(page);
  expect(await stored()).toMatchObject({ status: 'draft', source: sourceId, login: null });
  await preview.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
  const send = preview.getByRole('button', { name: 'Send request' });
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toBeVisible();
  expect(await stored()).toMatchObject({ status: 'sent', login: null });
  // The link's token as the email would carry it, so this test can open the page (only its hash is stored).
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const id = (await stored())?.id ?? '';
    const hash = createHash('sha256').update(token).digest('hex');
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`update evidence.portal_token set token_hash = ${hash} where request_id = ${id}`),
    );
  } finally {
    await db.$client.end();
  }
});

test('Scenario: Cancelling at GitHub, or an expired link, records nothing (keyboard)', async ({ page }) => {
  await page.goto(`/r/${token}`);
  await expect(page.getByRole('heading', { level: 2, name: '3. Prove your GitHub account' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /GitHub/ })).toHaveCount(0);
  // Nobody signs in here, so `goto` does not wait for React: a press before it is lost.
  const prove = page.getByRole('button', { name: 'Sign in with GitHub' });
  await hydrated(prove);
  await prove.press('Enter');
  await page.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(page.getByText('GitHub sign-in was cancelled. Nothing was recorded.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
  expect(await stored()).toMatchObject({ status: 'opened', login: null });

  // A state nobody issued, from a browser that started nothing.
  const bad = await page.goto(`/r/github/callback?state=${'A'.repeat(43)}&code=synthetic`);
  expect(bad?.status()).toBe(400);
  await expect(page.getByText('This sign-in link has expired. Start again from your upload page.')).toBeVisible();
  expect(await stored()).toMatchObject({ login: null });
});

test('Scenario: She signs in, the proof is recorded and the recruiter sees it (keyboard)', async ({ page }) => {
  const callbacks: string[][] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/r/github/callback') callbacks.push([...url.searchParams.keys()].toSorted());
  });
  await page.goto(`/r/${token}`);
  await answerAsks(page);
  // Nobody signs in here, so `goto` does not wait for React: a press before it is lost.
  const prove = page.getByRole('button', { name: 'Sign in with GitHub' });
  await hydrated(prove);
  await prove.press('Enter');
  await page.getByRole('textbox', { name: 'Login' }).fill('Maria-Credalent-Example');
  await page.getByRole('button', { name: 'Authorize' }).press('Enter');
  await expect(page.getByText('GitHub account confirmed: maria-credalent-example')).toBeVisible();
  // Nothing personal in an address: the callback carries only the code and the state.
  expect(callbacks).toStrictEqual([['code', 'state']]);
  expect(new URL(page.url()).pathname).toBe(`/r/${token}`);
  // What she had answered was saved before she left for GitHub.
  for (const box of await page.getByRole('checkbox', { name: INTERVIEW }).all()) await expect(box).toBeChecked();
  // Back from GitHub the page loads again: a key pressed before it hydrates is lost.
  const sendButton = page.getByRole('button', { name: 'Send to the hiring team' });
  await hydrated(sendButton);
  await sendButton.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Thank you, Maria.' })).toBeVisible();
  // Her CV profile's read is hers by its owner; signing in writes nothing on a read until a re-read matches commits.
  expect(await stored()).toMatchObject({ status: 'answered', login: 'maria-credalent-example', readLogin: null });

  await signedIn(page, `/app/candidates/${personId}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: MARIA })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^Account confirmed by GitHub sign-in, \d{1,2} \w{3}$/)).toBeVisible();
  await expect(page.getByText('GitHub account not confirmed', { exact: true })).toHaveCount(0);
});

test('Scenario: A nominated manager confirms one claim, recorded by role only (keyboard)', async ({ page }) => {
  const claim = 'Raised regression coverage to 85%';
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const evidence = createEvidence(
      workspaces,
      audit,
      undefined,
      createCandidateJobResolver(createJobs(workspaces, audit)),
    );
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, jobId);
      await evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: new Date('2026-11-10T08:00:00.000Z'),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: claim,
            excerptSpan: null,
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim until a document or a second source supports it.',
            competencies: [{ jobId, competencyId: rubric?.competencies[0]?.id ?? '', level: 3 }],
          },
        ],
        synthetic: true,
      });
    });
  } finally {
    await db.$client.end();
  }

  await signedIn(page, `/app/candidates/${personId}?job=${jobId}`);
  await page.getByRole('link', { name: 'Record a reference' }).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Record a reference' })).toBeVisible();
  await choose(page.getByLabel('How the referee was chosen'), 'Nominated by the candidate');
  await choose(page.getByLabel('Relationship to the candidate'), 'Manager');
  await choose(page.getByLabel('Seniority relative to the candidate'), 'More senior');
  await page.getByLabel('Worked together from').fill('2023-03');
  await page.getByLabel('Worked together to').fill('2025-06');
  await page.getByRole('combobox', { name: 'Claim 1' }).click();
  await page.getByRole('option', { name: new RegExp(claim) }).click();
  await choose(page.getByLabel('What did the referee confirm?'), 'Confirmed');
  await page.getByLabel('Referee’s words').fill('Synthetic: saw the coverage report.');
  await page.getByRole('button', { name: 'Save', exact: true }).press('Enter');
  await expect(
    page.getByText(/Manager, more senior · Worked together Mar 2023 to Jun 2025 · Nominated by the candidate$/),
  ).toBeVisible();
  await expect(page.getByText(`Confirmed: ${claim}`)).toBeVisible();
});
