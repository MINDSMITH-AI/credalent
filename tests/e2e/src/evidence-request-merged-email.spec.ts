import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createEvidence, createEvidenceRecords } from '@credalent/evidence/composition';
import { applicationRecords, createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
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

// AIV-P1-296, a step of J2: Sara Al Qahtani applied first with a CV and no email; her address came on a second record
// that merged into hers automatically ("1 duplicate merged"), as in seed.ts. While the merge stands her request is
// emailed with follow-ups; once an admin undoes it, it goes by a copied link (AIV-P2-163: "Copy link", then "I sent it") with "No email on file for this
// candidate.". A workspace of its own, so the undo moves nobody another spec reads. No fixture answers the draft, so the
// template stands in and is rewritten first. The recipient address is sealed in the queued row; the services' unit
// tests (evidenceRequest.test.ts) and tests/integration/src/duplicates.test.ts prove which address it is.

const SARA = 'Sara Al Qahtani';
const SARA_EMAIL = 'sara.alqahtani@example.com';
const MESSAGE = 'Hi Sara, could you share the evaluation report behind the answer accuracy figure on your CV?';
let creator: string;
let creatorUserId: string;
let workspaceId: string;
let jobId: string;
let sara: string;

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

/** Runs `work` as the workspace's creator (an admin) on a connection of its own. */
async function asCreator<T>(
  work: (ctx: WorkspaceContext, modules: ReturnType<typeof modulesOf>) => Promise<T>,
): Promise<T> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const modules = modulesOf(db);
    return await modules.workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(ctx, modules));
  } finally {
    await db.$client.end();
  }
}

function modulesOf(db: ReturnType<typeof createDb>) {
  const audit = createAudit(db);
  const workspaces = createWorkspaces(db, audit);
  const jobs = createJobs(workspaces, audit);
  const applied = createCandidateJobResolver(jobs);
  const candidates = createCandidates(workspaces, undefined, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(),
  });
  return {
    workspaces,
    jobs,
    candidates,
    intake: createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit),
    evidence: createEvidence(workspaces, audit, undefined, applied),
    assessment: createAssessment(workspaces, audit, jobs, undefined, applied),
  };
}

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+merged-email-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Merged email ${stamp}`));
  await asCreator(async (ctx, { jobs, intake, evidence, assessment }) => {
    const job = await jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic e2e job for a merged record’s email.',
      synthetic: true,
    });
    jobId = job.id;
    const saved = await jobs.saveRubric(ctx, job.id, {
      successStatement: 'Ships reliable AI features.',
      competencies: [competency('Python service engineering', 60), competency('Retrieval and evaluation', 40)],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
    if (!rubric) throw new Error('The rubric was not approved.');
    const cv = { type: 'cv_hash' as const, value: `${stamp}`.padStart(64, '0') };
    const email = { type: 'email' as const, value: SARA_EMAIL };
    // Her CV with no email, then her address alone (a second record), then both: the second merges into hers.
    for (const identifiers of [[cv], [email], [email, cv]]) {
      const { personId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: { displayName: SARA, identifiers, synthetic: true },
        source: 'email',
        fileIds: [crypto.randomUUID()],
      });
      sara ||= personId;
    }
    await evidence.recordEvidence(ctx, {
      candidateId: sara,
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
          excerpt: 'raised answer accuracy from 71% to 88%',
          excerptSpan: null,
          provenance: 'claim',
          strength: 'supporting',
          limit: 'CV statement only; nothing to inspect yet.',
          competencies: [
            {
              jobId: job.id,
              competencyId: rubric.competencies.find((c) => c.name === 'Retrieval and evaluation')?.id ?? '',
              level: 4,
            },
          ],
        },
      ],
      synthetic: true,
    });
    await assessment.assessCandidate(ctx, {
      candidateId: sara,
      jobId: job.id,
      rubric: { versionId: rubric.id, competencies: rubric.competencies },
      evidence: await evidence.listEvidenceForCandidate(ctx, sara, job.id),
    });
  });
});

/** Sara's open request as stored: status, channel, follow-ups, and the emails queued for it. */
const stored = () =>
  asCreator(async (ctx) => {
    const [row] = await ctx.tx.execute<{
      id: string;
      status: string;
      channel: string | null;
      followUps: number;
      afterDays: number;
    }>(sql`
      select id, status, sent_channel as channel, follow_up_max_count as "followUps",
        follow_up_after_days as "afterDays" from evidence.request
      where candidate_id = ${sara} and job_id = ${jobId} and status <> 'closed'`);
    const [emails] = await ctx.tx.execute<{ n: number }>(
      sql`select count(*)::int as n from notifications.message where caused_by::text = ${row?.id ?? ''}`,
    );
    return {
      id: row?.id ?? '',
      status: row?.status,
      channel: row?.channel,
      followUps: row?.followUps,
      afterDays: row?.afterDays,
      emails: emails?.n,
    };
  });

/** Opens Sara's preview from her profile by keyboard and rewrites the template; every URL the page asks for is kept. */
async function openPreview(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: SARA })).toBeVisible();
  await page.getByRole('button', { name: 'Request evidence', exact: true }).first().focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: `Preview: evidence request to ${SARA}` });
  await expect(card).toBeVisible();
  await card.getByRole('textbox', { name: 'Message' }).fill(MESSAGE);
  return { card, urls };
}

test.describe.serial('a merged record’s email', () => {
  test('Scenario: Sara’s request is emailed and follow-ups are scheduled (keyboard, axe)', async ({ page }) => {
    await signIn(page, { email: creator });
    const { card, urls } = await openPreview(page);
    await expect(card).toContainText('Sends by email, with replies to you.');
    await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
    const send = card.getByRole('button', { name: 'Send request' });
    await expect(send).toBeEnabled();
    await expectAccessible(page);
    await send.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toContainText(
      `Evidence request sent to ${SARA}.`,
    );
    await expect(page.getByText('No email on file for this candidate.')).toHaveCount(0);
    // One email queued, with the workspace's follow-ups: after 2 days, up to 2.
    expect(await stored()).toMatchObject({
      status: 'sent',
      channel: 'email',
      followUps: 2,
      afterDays: 2,
      emails: 1,
    });
    // The address never travels in a URL (AGENTS.md 1.2).
    expect(urls.filter((url) => decodeURIComponent(url).includes(SARA_EMAIL))).toEqual([]);
  });

  test('Scenario: After the merge is undone, Sara’s request goes by link (keyboard)', async ({ page }) => {
    await asCreator(async (ctx, { candidates, evidence }) => {
      const sent = await evidence.getOpenRequest(ctx, sara, jobId);
      if (sent) await evidence.closeRequest(ctx, sent.id);
      const [report] = await candidates.detectDuplicates(ctx, [sara]);
      await candidates.unmergePeople(ctx, report?.merged[0]?.mergeId ?? '', 'Two different people');
    });
    await signIn(page, { email: creator });
    const { card } = await openPreview(page);
    await expect(card.getByRole('button', { name: 'Send request' })).toHaveCount(0);
    await expect(card).toContainText('No email on file for this candidate.');
    await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
    // AIV-P2-163: the confirm is "Copy link", and only "I sent it" sends it by that link.
    const confirm = card.getByRole('button', { name: 'Copy link' });
    await expect(confirm).toBeEnabled();
    await confirm.focus();
    await page.keyboard.press('Enter');
    const step = page.getByRole('dialog', { name: `Send the link to ${SARA} yourself` });
    await expect(step).toContainText('Credalent cannot email them, so no reminder goes.');
    expect(await stored()).toMatchObject({ status: 'draft', emails: 0 });
    await step.getByRole('button', { name: 'I sent it' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toContainText(
      `Evidence request sent to ${SARA}.`,
    );
    // A link request keeps the follow-up policy; with no email on file it only goes Quiet on schedule.
    expect(await stored()).toMatchObject({ status: 'sent', channel: 'link', followUps: 2, emails: 0 });
    // The restored second record holds the address as its own again.
    const restored = await asCreator(async (ctx, { candidates }) => {
      const people = await candidates.listPeople(ctx);
      const second = people.find((p) => p.displayName === SARA && p.id !== sara);
      return second && candidates.contactEmails(ctx, second.id);
    });
    expect(restored).toEqual([SARA_EMAIL]);
  });
});
