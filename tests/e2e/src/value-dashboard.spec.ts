import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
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

// AIV-P2-025 to 027 and AIV-P2-032, the J4 step "record the hire and see Observed", and AIV-P1-326: a workspace of its
// own with one approved job, three assessed candidates in a decided pack (Sara advanced) and a competency nobody's real
// work backs. What the page draws is ValueDashboard.test.tsx; who may open it is request.test.ts and navigation.test.ts.
// The worker does not run here: the hire's insights row and the 11 held interviews are written as its consumers write
// them (tests/integration proves the consumers). Serial: the baseline and the hire change what later tests read.
test.describe.configure({ mode: 'serial' });

const NAMES = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];
let recruiter: string;
let workspaceId: string;
let jobId: string;
let packPath: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `alex+value-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Value ${stamp}`);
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
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the value dashboard.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Python service engineering',
            evidenceExpected: 'Evidence of python service engineering',
            weightPercent: 90,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
          {
            name: 'Arabic and bilingual NLP',
            evidenceExpected: 'Evidence of Arabic NLP work',
            weightPercent: 10,
            levelNeeded: 2,
            type: 'desirable',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      const [python, nlp] = rubric?.competencies ?? [];
      if (!python || !nlp) throw new Error('The rubric was not approved.');
      const members: { candidateId: string }[] = [];
      for (const [i, name] of NAMES.entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'repository',
            label: 'rag-service',
            url: 'https://code.credalent.example/candidate/rag-service',
            blobFileId: null,
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: 'Commit history',
          },
          items: [
            {
              excerpt: 'authored 301 of 340 commits',
              excerptSpan: null,
              provenance: 'corroborated',
              strength: 'strong',
              limit: 'Shows the code, not its use.',
              competencies: [{ jobId: job.id, competencyId: python.id, level: 4 }],
            },
          ],
          synthetic: true,
        });
        // A CV claim on the NLP competency: a claim counts zero, so the competency stays thin and can be asked about.
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: {
            kind: 'cv',
            label: 'CV',
            url: null,
            blobFileId: crypto.randomUUID(),
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: null,
            checkMethod: null,
          },
          items: [
            {
              excerpt: 'Built an Arabic dialect classifier',
              excerptSpan: null,
              provenance: 'claim',
              strength: 'supporting',
              limit: 'A claim on the CV, not inspected work.',
              competencies: [{ jobId: job.id, competencyId: nlp.id, level: 3 }],
            },
          ],
          synthetic: true,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric?.id ?? '', competencies: rubric?.competencies ?? [] },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        members.push({ candidateId: personId });
      }
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId: job.id,
        name: 'Round 2 shortlist',
        members,
      });
      packPath = `/app/jobs/${job.id}/packs/${packId}`;
    });
    // The recruiter records the decisions (AIV-P1-217): Sara advances, the others are held.
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const pack = await decisions.getPack(ctx, packPath.split('/').at(-1) ?? '');
      if (!pack) throw new Error('No pack');
      await decisions.recordDecisions(ctx, {
        packId: pack.id,
        decisions: pack.members.map((m, i) => ({
          candidateId: m.candidateId,
          decision: i === 0 ? ('advance' as const) : ('hold' as const),
          note: 'Round 2 shortlist decided.',
        })),
      });
    });
  } finally {
    await db.$client.end();
  }
});

/** Counts in this spec's workspace. */
async function stored(query: ReturnType<typeof sql>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => Number((await tx.execute<{ n: number }>(query))[0]?.n));
  } finally {
    await db.$client.end();
  }
}

async function openValue(page: Page) {
  await signIn(page, { email: recruiter });
  await page.goto('/app/value');
  await expect(page.getByRole('heading', { level: 1, name: 'Value dashboard' })).toBeVisible();
}
const northStar = (page: Page) => page.getByRole('region', { name: /Interviews per hire/ });

test('Scenario: Drafting an evidence request sends nothing', async ({ page }) => {
  await openValue(page);
  const draft = page.getByRole('button', {
    name: 'Request evidence for Arabic and bilingual NLP, Senior AI Engineer',
  });
  await expect(async () => {
    await draft.click({ timeout: 1000 });
    await expect(page.getByText('Not sent yet')).toBeVisible({ timeout: 2000 });
  }).toPass();
  expect(await stored(sql`select count(*)::int as n from notifications.message`)).toBe(0);
  expect(await stored(sql`select count(*)::int as n from notifications.outbox`)).toBe(0);
});

test('Scenario: Adding our own baseline', async ({ page }) => {
  await openValue(page);
  await expectAccessible(page);
  const dialog = page.getByRole('dialog', { name: 'Add your baseline' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Add your baseline' }).click();
    await expect(dialog).toBeVisible({ timeout: 500 });
  }).toPass();
  await dialog.getByRole('textbox', { name: 'Interviews per hire' }).fill('16');
  await dialog.getByRole('textbox', { name: 'Where it comes from' }).fill('Last 6 hires, 2025');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(northStar(page).getByText('Your baseline')).toBeVisible();
  await expect(northStar(page)).toContainText('11.2');
  expect(await stored(sql`select count(*)::int as n from audit.entry where action = 'insights.baseline_changed'`)).toBe(
    1,
  );
});

test('J4 "record the hire and see Observed": the recruiter records Sara hired; with 11 interviews held it reads 11, Observed', async ({
  page,
}) => {
  await signIn(page, { email: recruiter });
  await page.goto(packPath);
  const open = page.getByRole('button', { name: 'Record hire for Sara Al Qahtani' });
  await expect(page.getByRole('button', { name: 'Record hire for Arjun Menon' })).toHaveCount(0);
  const preview = page.getByRole('region', { name: 'Preview: record Sara Al Qahtani as hired' });
  await expect(async () => {
    await open.click();
    await expect(preview).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Offer accepted after Round 2.');
  await preview.getByRole('button', { name: 'Record hire' }).click();
  await expect(page.getByText(/^Sara Al Qahtani: hired\. Recorded by /)).toBeVisible();
  expect(await stored(sql`select count(*)::int as n from audit.entry where action = 'hire.recorded'`)).toBe(1);
  expect(await stored(sql`select count(*)::int as n from notifications.message`)).toBe(0);

  // The worker's insights consumers: the hire (HireCompleted.v1) and 11 interviews held on the job.
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx.execute(sql`insert into insights.hire (workspace_id, application_id, job_id, completed_at)
        values (${workspaceId}, gen_random_uuid(), ${jobId}, now())`);
      await tx.execute(sql`insert into insights.interview (workspace_id, interview_id, job_id, completed_at)
        select ${workspaceId}, gen_random_uuid(), ${jobId}, now() from generate_series(1, 11)`);
    });
  } finally {
    await db.$client.end();
  }
  await page.context().clearCookies();
  await openValue(page);
  await expect(page.getByText('1 hire, small sample. Observed.')).toBeVisible();
  await expect(northStar(page)).toContainText('11');
  await expect(page.getByText(/^1 open job, 0 drafts, 1 completed hire\. As of /)).toBeVisible();
});

/** The Jobs list's "People with evidence" figure, from each active card's "People with evidence: 3 of 11" line, summed. */
async function evidenceFoundOnJobs(page: Page) {
  await page.goto('/app/jobs');
  await expect(page.getByRole('article').first()).toBeVisible();
  const cells = await page
    .getByRole('article')
    .getByText(/^People with evidence: \d+ of \d+$/)
    .allTextContents()
    .then((all) => all.map((text) => text.replace('People with evidence: ', '')));
  return cells
    .map((text) => /^(\d+) of (\d+)$/.exec(text))
    .filter((m) => m !== null)
    .reduce((sum, m) => ({ n: sum.n + Number(m[1]), of: sum.of + Number(m[2]) }), { n: 0, of: 0 });
}

// AIV-P1-326: the dashboard tells the same story as Jobs, Interviews and My desk, over the seeded "Demo" workspace
// (seed.ts), where Daniel Novak is In progress in Round 1 of Senior AI Engineer. Reads only.
test('Scenarios: Value agrees with Interviews, Jobs and My desk', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com' });

  // Interviews: Daniel Novak is under way in Round 1.
  await page.goto('/app/interviews?show=list');
  await expect(
    page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('cell', { name: 'In progress' }),
  ).toBeVisible();

  const found = await evidenceFoundOnJobs(page);
  expect(found.of).toBeGreaterThan(0);

  await page.goto('/app');
  await expect(page.getByRole('region', { name: 'What needs you today' })).toBeVisible({ timeout: 15_000 });
  const desk = await page.getByRole('region', { name: 'What needs you today' }).getByRole('listitem').allTextContents();
  expect(desk.length).toBeGreaterThan(0);

  await page.goto('/app/value');
  await expect(page.getByRole('heading', { level: 1, name: 'Value dashboard' })).toBeVisible();
  // Scenario: People with evidence means one thing: the Jobs list's "N of M", Observed.
  const evidence = page
    .getByRole('region', { name: 'Supporting metrics' })
    .locator('div.rounded-card')
    .filter({ has: page.getByText('People with evidence', { exact: true }) });
  await expect(evidence).toContainText(`${found.n} of ${found.of}`);
  await expect(evidence).toContainText('Observed');
  // Scenario: Decisions list matches the Desk: the same cards, from the same source.
  await expect(page.getByRole('region', { name: 'Needs a human decision' }).getByRole('listitem')).toHaveText(desk);
});
