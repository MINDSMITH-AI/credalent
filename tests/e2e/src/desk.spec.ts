import { assess } from '@credalent/assessment';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createAssessment } from '@credalent/assessment/composition';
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
import { describeJob, expectAccessible, pickJobTypeAndTitle } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { auditNote, auditNoteText } from './demo.ts';

// AIV-P1-266, J4 "recruiter opens My desk" (board S.1) and AIV-P1-084: the two things a person does from the desk, stored.
// A Gulf Talent Partners agency workspace of its own with Falcon Pay's QA Automation Engineer: each result is what
// assess() computes from levels written here, inserted into assessment.result as the worker would store it. A solo
// workspace of its own for the scoring guide; drafting answers from tests/e2e/ai-fixtures.json (senior-ai-engineer). The
// cards, the greeting and who sees them are tested in apps/web features/desk and tests/integration (assessment, desk).

let creator: string;
let creatorUserId: string;
let workspaceId: string;
let qaJob: string;
const applicationOf = new Map<string, string>();

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

// [name, backed level per competency (weights 50, 30, 20, each needing 3), verified level of the first]: assess() gives
// 93, 93, 80 with over half verified (Interview); 83 and 80 with none verified (Verify first); 53 (Maybe); Youssef not
// assessed (AIV-P1-073: the best score is read from what was stored, never typed).
const CAST = [
  ['Priya Nair', [5, 4, 2], 5],
  ['Daniel Novak', [4, 5, 2], 4],
  ['Hessa Al Mazrouei', [5, 4, 0], 5],
  ['Arjun Menon', [5, 2, 2], 0],
  ['Omar Al Suwaidi', [4, 4, 0], 0],
  ['Maria Santos', [2, 2, 0], 0],
  ['Youssef Aziz', null, 0],
] as const;
const INTERVIEW = ['Priya Nair', 'Daniel Novak', 'Hessa Al Mazrouei'];
/** One linked evidence item, Strong, at a level. */
const link = (competencyId: string, level: number, provenance: 'submitted' | 'corroborated') =>
  ({ itemId: crypto.randomUUID(), competencyId, level, strength: 'strong', provenance }) as const;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `layla+desk-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Gulf Talent Partners ${stamp}`);
  workspaceId = made.workspaceId;
  creatorUserId = made.creatorUserId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      await workspaces.setWorkspaceType(ctx, 'agency');
      const falcon = await workspaces.addClient(ctx, 'Falcon Pay');
      const approvedJob = async (title: string, clientId: string) => {
        const job = await jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: `${title}, synthetic e2e job for My desk.`,
          clientId,
          synthetic: true,
        });
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable test suites.',
          competencies: [
            competency('Test automation design', 50),
            competency('CI pipelines', 30),
            competency('API testing', 20),
          ],
        });
        await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
        return job.id;
      };
      qaJob = await approvedJob('QA Automation Engineer', falcon.id);
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, qaJob);
      if (!rubric) throw new Error('The rubric was not approved.');
      const people = new Map<string, string>();
      for (const [i, [name]] of CAST.entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: qaJob,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        people.set(name, personId);
        applicationOf.set(name, applicationId);
      }
      // Out of the Inbox, so no "Triage new applications" card joins the three the board draws.
      await intake.moveFromInbox(ctx, { applicationIds: [...applicationOf.values()], to: 'assessing' });
      for (const [name, levels, verified] of CAST) {
        if (!levels) continue;
        // Submitted work at each level; the first competency's verified level also from a corroborated item.
        const a = assess(
          { versionId: rubric.id, competencies: rubric.competencies },
          rubric.competencies
            .flatMap((c, i) => [
              link(c.id, levels[i] ?? 0, 'submitted'),
              ...(i === 0 ? [link(c.id, verified, 'corroborated')] : []),
            ])
            .filter((l) => l.level > 0),
        );
        await ctx.tx.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id,
            rubric_version_id, backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence,
            competencies, assessed_at)
          values (${crypto.randomUUID()}, ${workspaceId}, ${people.get(name)}, ${qaJob}, ${rubric.id}, ${a.backedScore},
            ${a.upperBound}, ${a.meetsNeed}, ${a.competencyCount}, ${JSON.stringify(a.missingCritical)}::jsonb,
            ${a.confidence}, ${JSON.stringify(a.competencies)}::jsonb, now())`);
      }
      // Arjun's and Omar's requests went out 2 days ago, unanswered. No contract records a sent request without the
      // email worker, so they are hand-written, as tests/e2e/seed.ts writes Omar's.
      for (const name of ['Arjun Menon', 'Omar Al Suwaidi'])
        await ctx.tx.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by,
            message, status, sent_at, created_at)
          values (${crypto.randomUUID()}, ${workspaceId}, ${people.get(name)}, ${qaJob}, ${creatorUserId},
            'Synthetic evidence request.', 'sent', now() - interval '2 days', now() - interval '2 days')`);
      // A shortlist ready and not shared with Falcon Pay.
      await decisions.createPack(ctx, {
        reason: 'Shortlist for Falcon Pay',
        jobId: qaJob,
        name: 'Shortlist',
        members: [{ candidateId: people.get('Priya Nair') ?? '' }],
      });
    });
  } finally {
    await db.$client.end();
  }
});

async function openDesk(page: Page) {
  await signIn(page, { email: creator });
  await page.goto('/app');
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible({
    timeout: 15_000,
  });
}

const actionCards = (page: Page) => page.getByRole('region', { name: 'What needs you today' }).getByRole('listitem');
/** The three's stages and their stage-change audit entries; and every email queued in the workspace. */
const chosen = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const ids = INTERVIEW.map((name) => applicationOf.get(name) ?? '');
    return await withWorkspace(db, workspaceId, async (tx) => ({
      stages: (
        await tx.execute<{ stage: string }>(
          sql`select stage from intake.application where id in (${sql.join(ids, sql`, `)}) order by stage`,
        )
      ).map((r) => r.stage),
      audited: [
        ...(await tx.execute<{
          actor: string;
          note: string;
        }>(sql`select actor_id as actor, ${auditNote} from audit.entry
          where action = 'application.stage_changed' and ${auditNoteText} = 'First three from the desk'`)),
      ],
      emails: (await tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.message`))[0]?.n,
    }));
  } finally {
    await db.$client.end();
  }
};

test('Scenario: "Invite all 3" is a preview first; nothing changes until she confirms with a reason (keyboard)', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await openDesk(page);
  const invite = page.getByRole('link', { name: 'Invite all 3: QA Automation Engineer' });
  await invite.focus();
  await page.keyboard.press('Enter');
  // The ranking page compiles on first open: slow on a cold dev server.
  const preview = page.getByRole('dialog', { name: 'Preview: 3 people chosen for interview' });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  // The link is read once: the address drops it, so a reload does not reopen the preview.
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${qaJob}/candidates`));
  await expect(page).not.toHaveURL(/invite=/);
  for (const name of INTERVIEW) await expect(preview).toContainText(name);
  expect((await chosen()).stages).toEqual(['assessing', 'assessing', 'assessing']);

  await preview.getByRole('textbox', { name: 'Reason' }).fill('First three from the desk');
  await preview.getByRole('button', { name: 'Choose 3 for interview' }).click();
  await expect(page.getByText(/^3 people chosen for interview\./)).toBeVisible();
  const after = await chosen();
  expect(after.stages).toEqual(['interview', 'interview', 'interview']);
  // Each move audited with who and why; nobody contacted.
  expect(after.audited).toEqual(INTERVIEW.map(() => ({ actor: creatorUserId, note: 'First three from the desk' })));
  expect(after.emails).toBe(0);

  // Back on the desk, the three are chosen: the card is gone and the job's next action is still the shortlist.
  await page.goto('/app');
  await expect(actionCards(page).filter({ hasText: 'Ready to interview' })).toHaveCount(0);
});

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

async function saveDraft(page: Page, title: string) {
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await pickJobTypeAndTitle(page, title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByText('Weights total 100%')).toBeVisible();
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Job saved\./ })).toBeVisible();
}

test('Scenario: A solo recruiter approves a draft from My desk', async ({ page }) => {
  // A solo workspace of its own: Nadia's must stay empty for jobs-list.spec.ts "Empty workspace".
  const solo = `solo.desk.${Date.now()}@example.com`;
  await approvedWorkspace(solo, `Solo ${Date.now()}`);
  await signIn(page, { email: solo });
  await page.waitForURL(/\/app/);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  const title = `Desk AI Engineer ${Date.now()}`;
  await saveDraft(page, title);

  await page.goto('/app');
  // SAFETY: mutation check: dropped the rubrics to approve from loadDesk's action cards -> this test failed (no
  // "{title}. Assessment cannot start." card)
  await expect(page.getByText(`${title}. Assessment cannot start.`)).toBeVisible();
  // Counted in what needs her today; its job's card waits on the scoring guide, so it asks for nothing else.
  await expect(page.getByText(/^\w+day \d{1,2} \w+\. 1 thing needs you today\.$/)).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('link', { name: `Review the scoring guide: ${title}` }).click();
  await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]+\/rubric$/);
  // AIV-P1-165: approving is confirmed in the preview card, with a reason.
  await page.getByRole('button', { name: 'Approve scoring guide' }).click();
  await page.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Matches the job description');
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Version 1 is approved. Assessment can now start for this job.' }),
  ).toBeVisible();

  await page.goto('/app');
  await expect(page.getByText(`${title}, version 1.`)).toHaveCount(0);
});
