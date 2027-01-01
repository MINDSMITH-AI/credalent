import { createAssessment, createCvLineRescoreJob } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import type { RecordEvidenceInput } from '@credalent/evidence';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import { createApplicationReads, createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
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

// AIV-P1-107, a step of J2: "Request evidence (3)" for the three ticked candidates on the Evidence page opens the shared evidence request preview and
// sends only on "Send 3 requests". A workspace of its own, following up after 3 days, at most once: Priya Nair, Omar Al
// Suwaidi and Maria Santos each have one claim on a Senior AI Engineer job and a request in "Draft ready" with a message
// saved on it (so no model or template is involved) and an email on record. The email is queued (OUTBOUND on); nothing
// is delivered here. Ticking and Cancel are tested in apps/web features/job-evidence and evidence-requests.
const PEOPLE = ['Priya Nair', 'Omar Al Suwaidi', 'Maria Santos'];
let creator: string;
let workspaceId: string;
let jobId: string;

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

const item = (
  candidateId: string,
  competencyId: string,
  provenance: 'claim' | 'corroborated',
  excerpt: string,
): RecordEvidenceInput => ({
  candidateId,
  source: {
    kind: provenance === 'claim' ? 'cv' : 'repository',
    label: provenance === 'claim' ? 'CV' : 'rag-service',
    url: provenance === 'claim' ? null : 'https://code.credalent.example/candidate/rag-service',
    blobFileId: null,
    capturedAt: new Date('2026-11-10T08:00:00.000Z'),
    checkedAt: provenance === 'claim' ? null : new Date('2026-11-12T08:00:00.000Z'),
    checkMethod: provenance === 'claim' ? null : 'Commit history',
  },
  items: [
    {
      excerpt,
      excerptSpan: provenance === 'claim' ? 'page 1' : null,
      provenance,
      strength: provenance === 'claim' ? 'supporting' : 'strong',
      limit: 'Synthetic limit statement.',
      competencies: [{ jobId, competencyId, level: 4 }],
    },
  ],
  synthetic: true,
});

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ap+evidence-page-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Evidence page ${stamp}`);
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
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      await workspaces.updateSettings(ctx, { evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 });
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for evidence requests from the Evidence page.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60), competency('Cost and reliability', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const [python, cost] = ['Python service engineering', 'Cost and reliability'].map(
        (name) => rubric.competencies.find((c) => c.name === name)?.id ?? '',
      );
      for (const [i, name] of PEOPLE.entries()) {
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
        await evidence.recordEvidence(ctx, item(personId, python ?? '', 'corroborated', 'authored 301 of 340 commits'));
        await evidence.recordEvidence(ctx, item(personId, cost ?? '', 'claim', 'cut inference cost by 40%'));
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        await ctx.tx.execute(
          sql`update candidates.person set emails = array[${`applicant${i + 1}.${stamp}@example.com`}] where id = ${personId}`,
        );
        const draft = await evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job.id });
        await evidence.saveRequestMessage(
          ctx,
          draft.id,
          `Hi ${name.split(' ')[0] ?? ''}, could you share anything that shows the inference cost cut?`,
        );
      }
    });
  } finally {
    await db.$client.end();
  }
});

/** The job's requests and the emails each queued, by status. */
const requests = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ status: string; emails: number; afterDays: number; maxCount: number }>(sql`select r.status,
        (select count(*)::int from notifications.message m where m.caused_by::text = r.id::text) as emails,
        r.follow_up_after_days as "afterDays", r.follow_up_max_count as "maxCount"
        from evidence.request r where r.job_id = ${jobId} order by r.status`),
    );
  } finally {
    await db.$client.end();
  }
};

async function openEvidence(page: Page) {
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/evidence`);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent', { timeout: 15_000 });
}
/** AIV-P1-553: the primary button shows only for ticked rows, so the three not yet asked are ticked with the list's own box. */
const tickThree = (page: Page) =>
  // A click before the page hydrates is lost: tick until the bulk button shows the three.
  expect(async () => {
    await page
      .getByRole('checkbox', { name: /^Select the 3 filtered candidates not yet asked/ })
      .check({ timeout: 1000 });
    await expect(page.getByRole('button', { name: 'Request evidence (3)' })).toBeVisible({ timeout: 1000 });
  }).toPass();
const preview = (page: Page) => page.getByRole('dialog', { name: 'Preview: evidence requests to 3 people' });
/** "Request evidence (3)"; a click before the page hydrates is lost, so it is pressed until the preview opens. */
async function openPreview(page: Page) {
  const button = page.getByRole('button', { name: 'Request evidence (3)' });
  await expect(async () => {
    if ((await preview(page).count()) === 0) await button.click({ timeout: 1000 });
    await expect(preview(page)).toBeVisible({ timeout: 2000 });
  }).toPass();
}

test('Scenario: Preview, then send: "Send 3 requests"', async ({ page }) => {
  await openEvidence(page);
  await tickThree(page);
  await openPreview(page);
  // Nothing is queued until "Send 3 requests" (AGENTS.md 1.5).
  expect((await requests()).every((r) => r.status === 'draft' && r.emails === 0)).toBe(true);
  await preview(page)
    .getByRole('textbox', { name: 'Reason, recorded in the audit log' })
    .fill('Missing backlog evidence');
  await preview(page).getByRole('button', { name: 'Send 3 requests' }).click();
  await expect(page.getByText('3 evidence requests sent. My desk will tell you if anyone goes quiet.')).toBeVisible();
  // Each sent with the workspace's policy, its own email queued.
  expect(await requests()).toEqual(PEOPLE.map(() => ({ status: 'sent', emails: 1, afterDays: 3, maxCount: 1 })));
  // The page re-reads the requests: nothing is ticked, so no bulk button, and no instruction (AIV-P1-333).
  await expect(page.getByRole('button', { name: /^Request evidence \(\d/ })).toHaveCount(0);
  await expect(page.getByText(/Evidence tab first/)).toHaveCount(0);
  // The three rows now read "Sent by email" (the status chip, AIV-P2-163) and lose their checkbox: nobody is asked twice.
  const rows = page.getByRole('list', { name: 'Evidence by candidate, biggest gap first' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  for (const row of await rows.all()) {
    await expect(row).toContainText('Sent by email');
    await expect(row.getByRole('checkbox')).toHaveCount(0);
  }
  await expectAccessible(page);
});

// AIV-P2-119 and AIV-P1-564, the gap journey: the recruiter previews who is missing what, drafts for both, sends one by
// link from the profile's skill, and the candidate sees the skill asked for. Priya Nair's CV only names "Vector search";
// Maria Santos has nothing at all. The drafting rules run on PostgreSQL in tests/integration evidence-gap-requests.
test.describe('Gaps by skill', () => {
  const COMPETENCY = 'Retrieval and evaluation';
  let owner: string;
  let space: string;
  let gapJob: string;
  let priya: string;

  test.beforeAll(async () => {
    const stamp = Date.now();
    owner = `ap+skill-gaps-${stamp}@example.com`;
    const made = await approvedWorkspace(owner, `Skill gaps ${stamp}`);
    space = made.workspaceId;
    const db = createDb(databaseUrl, { max: 1 });
    try {
      const audit = createAudit(db);
      const workspaces = createWorkspaces(db, audit);
      const jobs = createJobs(workspaces, audit);
      const applied = createCandidateJobResolver(jobs);
      const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
      const evidence = createEvidence(workspaces, audit, undefined, applied);
      const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
      await workspaces.withWorkspace({ userId: made.creatorUserId }, space, async (ctx) => {
        const job = await jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic e2e job for gaps by skill.',
          synthetic: true,
        });
        gapJob = job.id;
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable AI features.',
          competencies: [competency(COMPETENCY, 100)],
          skills: [
            {
              skillKey: 'vector_search',
              source: 'platform',
              competencies: [COMPETENCY],
              levelNeeded: 4,
              type: 'mandatory',
              weightPercent: null,
            },
          ],
        });
        const sent = await jobs.submitRubric(ctx, saved.id);
        await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
        const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, space, job.id);
        if (!rubric) throw new Error('The rubric was not approved.');
        for (const [i, name] of ['Priya Nair', 'Maria Santos'].entries()) {
          const { personId } = await receiveConfirmed(intake, ctx, {
            jobId: job.id,
            person: {
              displayName: name,
              identifiers: [{ type: 'cv_hash', value: `${stamp}${i}9`.padStart(64, '0') }],
              synthetic: true,
            },
            source: 'linkedin',
            fileIds: [crypto.randomUUID()],
          });
          if (i === 0) {
            priya = personId;
            const claim = item(personId, rubric.competencies[0]?.id ?? '', 'claim', 'Vector search');
            await evidence.recordEvidence(ctx, {
              ...claim,
              // `item` links the file's first job; this claim is on this describe's.
              items: claim.items.map((line) => ({
                ...line,
                competencies: (line.competencies ?? []).map((c) => ({ ...c, jobId: job.id })),
              })),
            });
          }
          await assessment.assessCandidate(ctx, {
            candidateId: personId,
            jobId: job.id,
            rubric: { versionId: rubric.id, competencies: rubric.competencies },
            evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
          });
          await ctx.tx.execute(
            sql`update candidates.person set emails = array[${`gap${i + 1}.${stamp}@example.com`}] where id = ${personId}`,
          );
        }
      });
      // The skill score is the worker's (AIV-P1-563): its re-score, with no model, reads the CV's skill name as a claim.
      await createCvLineRescoreJob({
        db,
        workspaceIds: async () => [space],
        audit,
        approvedRubric: createApprovedRubricReads().approvedRubric,
        evidenceForJob: readEvidenceForJobAsSystem,
        applications: createApplicationReads(),
        jobOpen: async () => true,
        identifiersOf: async () => null,
      })();
    } finally {
      await db.$client.end();
    }
  });

  const statuses = async () => {
    const db = createDb(databaseUrl, { max: 1 });
    try {
      const rows = await withWorkspace(db, space, (tx) =>
        tx.execute<{ status: string }>(sql`select status from evidence.request where job_id = ${gapJob}`),
      );
      return rows.map((r) => r.status).toSorted();
    } finally {
      await db.$client.end();
    }
  };

  test('Scenario: Preview the gaps, draft, send a skill request, and the candidate sees it', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, { email: owner });
    await page.goto(`/app/jobs/${gapJob}/evidence`);
    const gaps = page.getByRole('dialog', { name: /^Preview: evidence requests to \d+ (person|people)$/ });
    const open = page.getByRole('button', { name: 'Draft requests for the gaps that matter most' });
    const openGaps = () =>
      expect(async () => {
        if ((await gaps.count()) === 0) {
          await open.focus();
          await page.keyboard.press('Enter');
        }
        await expect(gaps.getByRole('button', { name: 'Draft 2 requests' })).toBeVisible({ timeout: 3000 });
      }).toPass();

    await openGaps();
    await expect(gaps.getByText(`Missing: ${COMPETENCY}, Vector search`)).toHaveCount(2);
    await expectAccessible(page);
    await gaps.getByRole('button', { name: 'Cancel' }).click();
    expect(await statuses()).toEqual([]);

    await openGaps();
    await gaps.getByRole('button', { name: 'Draft 2 requests' }).click();
    // The drafts open in the send preview; nothing is sent until its own button (AGENTS.md 1.5).
    const send = page.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
    await expect(send.getByRole('button', { name: 'Send 2 requests' })).toBeVisible({ timeout: 30_000 });
    expect(await statuses()).toEqual(['draft', 'draft']);
    await send.getByRole('button', { name: 'Cancel' }).click();

    // From the profile: the claim reads as one, unverified, and its skill is asked for by link.
    await page.goto(`/app/candidates/${priya}?job=${gapJob}`);
    const skills = page.getByRole('region', { name: 'Skill score' });
    await expect(skills.getByText('Claimed only, nothing to inspect')).toBeVisible();
    await expect(skills.getByText('Unverified')).toBeVisible();
    await expectAccessible(page);
    const card = page.getByRole('dialog', { name: 'Preview: evidence request to Priya Nair' });
    await expect(async () => {
      if ((await card.count()) === 0)
        await skills.getByRole('button', { name: 'Ask for: show work with Vector search' }).click({ timeout: 1000 });
      await expect(card.getByRole('textbox', { name: 'Message' })).toHaveValue(/Vector search/, { timeout: 3000 });
    }).toPass();
    // The template quotes her claim, so it is rewritten before anything can be sent.
    await card.getByRole('textbox', { name: 'Message' }).fill('Hi Priya, could you show your vector search work?');
    await card
      .getByRole('textbox', { name: 'Reason, recorded in the audit log' })
      .fill('Claimed only, nothing to inspect');
    await card.getByRole('button', { name: 'Copy link' }).click();
    const step = page.getByRole('dialog', { name: 'Send the link to Priya Nair yourself' });
    const link = await step.getByRole('textbox', { name: 'Link to the upload page' }).inputValue();
    await step.getByRole('button', { name: 'I sent it' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toBeVisible();
    await page.reload();
    await expect(skills.getByText(/^Requested \w+day \d/)).toBeVisible();
    await expect(skills.getByRole('button', { name: /^Ask for/ })).toHaveCount(0);

    // The candidate's page: the skill asked for, still open, apart from what they told us.
    await page.goto(new URL(link).pathname);
    await expect(page.getByText('1 skill still open')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Please show' })).toContainText('Vector search');
    await expect(page.getByText('You told us:')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Evidence we can inspect' }).first()).toBeVisible();
    await expectAccessible(page);
  });
});
