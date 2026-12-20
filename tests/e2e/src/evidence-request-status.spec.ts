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
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-163, J2: one evidence request status chip on the profile, Job Evidence and Results, an icon and a word; an
// expired link offers "Make a new link" on the profile, which sends nothing. A workspace of its own, whose creator is its
// admin: Sara Al Qahtani's request went by a copied link 31 days ago and its link has expired, Arjun Menon's went by
// email today, Noor Haddad answered hers, and Huda Al Mansoori's went by email 31 days ago and expired too (layer d2:
// an emailed request is given a new link the same way). The states are written as the module stores them; the follow-up and expiry
// paths themselves are proven on PostgreSQL (tests/integration evidence-follow-ups.test.ts). Serial: the last test
// replaces Sara's link.
test.describe.configure({ mode: 'serial' });

const SARA = 'Sara Al Qahtani';
const ARJUN = 'Arjun Menon';
const NOOR = 'Noor Haddad';
const HUDA = 'Huda Al Mansoori';
let creator: string;
let workspaceId: string;
let jobId: string;
const people = new Map<string, { personId: string; requestId: string }>();

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

// Each request as stored: status, channel, when it was sent and how long its link lasts from now.
const STATES = [
  [SARA, 'sent', 'link', '31 days', '-1 hour'],
  [ARJUN, 'sent', 'email', '1 hour', '30 days'],
  [NOOR, 'answered', 'email', '3 days', '27 days'],
  [HUDA, 'sent', 'email', '31 days', '-1 hour'],
] as const;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ap+request-status-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Request status ${stamp}`);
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
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the evidence request status chip.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60), competency('Arabic evaluation', 40)],
      });
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, [name, status, channel, sentAgo, expiresIn]] of STATES.entries()) {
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
              excerpt: 'built a Gulf Arabic evaluation set',
              excerptSpan: 'page 1',
              provenance: 'claim',
              strength: 'supporting',
              limit: 'Synthetic limit statement.',
              competencies: [{ jobId: job.id, competencyId: rubric.competencies[1]?.id ?? '', level: 4 }],
            },
          ],
          synthetic: true,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        const draft = await evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job.id });
        await ctx.tx.execute(sql`update evidence.request set status = ${status}, sent_channel = ${channel},
            follow_up_max_count = 0, sent_at = now() - ${sentAgo}::interval, message = 'Hi, could you share it?'
            where id = ${draft.id}`);
        await ctx.tx
          .execute(sql`insert into evidence.portal_token (workspace_id, request_id, token_hash, expires_at, created_at)
            values (${workspaceId}, ${draft.id}, ${crypto.randomUUID().replaceAll('-', '').repeat(2)},
              now() + ${expiresIn}::interval, now() - ${sentAgo}::interval)`);
        people.set(name, { personId, requestId: draft.id });
      }
    });
  } finally {
    await db.$client.end();
  }
});

/** A request's link expiry and the emails it has queued: a new link sends nothing. */
const linkOf = async (name: string) => {
  const { requestId } = people.get(name) ?? { requestId: '' };
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [row] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ live: boolean; emails: number }>(sql`select t.expires_at > now() + interval '29 days' as live,
        (select count(*)::int from notifications.message m where m.caused_by = t.request_id) as emails
        from evidence.portal_token t where t.request_id = ${requestId}`),
    );
    const entries = await createAudit(db).listFor(workspaceId, { type: 'evidence_request', id: requestId });
    return { ...row, last: entries.at(-1)?.action };
  } finally {
    await db.$client.end();
  }
};

async function signedIn(page: Page, path: string) {
  await signIn(page, { email: creator });
  await page.goto(path);
}

/** The chip's word, exact, once on the page; its icon is decorative and never the meaning. */
const chip = (page: Page, word: string) => page.getByText(word, { exact: true });

test('Scenario: Job Evidence and Results show each request as one chip, an icon and a word', async ({ page }) => {
  test.setTimeout(90_000);
  await signedIn(page, `/app/jobs/${jobId}/evidence`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  for (const word of ['Expired', 'Sent by email', 'Answered']) await expect(chip(page, word).first()).toBeVisible();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }

  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page.getByRole('link', { name: SARA }).first()).toBeVisible({ timeout: 30_000 });
  for (const word of ['Expired', 'Sent by email', 'Answered']) await expect(chip(page, word).first()).toBeVisible();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
});

test("Scenario: An expired link is replaced on a person's choice, by keyboard, and nothing is sent", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const sara = people.get(SARA)?.personId ?? '';
  await signedIn(page, `/app/candidates/${sara}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: SARA })).toBeVisible({ timeout: 30_000 });
  await expect(chip(page, 'Expired')).toBeVisible();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  // "Make a new link" opens the request's own flow; nothing changes until the person confirms there.
  const newLink = page.getByRole('button', { name: 'Make a new link' });
  await newLink.focus();
  await page.keyboard.press('Enter');
  // The request's own dialog: its chip, with its "Make a new link", then the preview to confirm.
  const request = page.getByRole('dialog', { name: `Evidence request to ${SARA}` });
  await expect(request.getByText('Expired', { exact: true })).toBeVisible();
  await request.getByRole('button', { name: 'Make a new link' }).press('Enter');
  const card = page.getByRole('dialog', { name: `Preview: a new upload-page link for ${SARA}` });
  await card.getByRole('button', { name: 'Make a new link' }).click();
  const fresh = request.getByRole('textbox', { name: 'Link to the upload page' });
  await expect(fresh).toHaveValue(/\/r\//);
  // A new link valid 30 days, audited, and no email queued.
  expect(await linkOf(SARA)).toEqual({ live: true, emails: 0, last: 'evidence_request.link_reissued' });
  // The new link with the one generic line, to copy or share on WhatsApp: no name, no number.
  await expect(request.getByRole('textbox', { name: 'Text to send, with the link' })).toHaveValue(
    /^You have been asked for a few details about your job application\. Open your private link: http.*\/r\//,
  );
  await expect(request.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\?text=You%20have%20been%20asked/,
  );
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: SARA })).toBeVisible({ timeout: 30_000 });
  await expect(chip(page, 'Sent by link')).toBeVisible();
  await expect(chip(page, 'Expired')).toHaveCount(0);
});

test('Scenario: An expired link sent by email is replaced the same way, and nothing is sent', async ({ page }) => {
  test.setTimeout(90_000);
  const huda = people.get(HUDA)?.personId ?? '';
  await signedIn(page, `/app/candidates/${huda}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: HUDA })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Make a new link' }).click();
  const request = page.getByRole('dialog', { name: `Evidence request to ${HUDA}` });
  await expect(request.getByText('Expired', { exact: true })).toBeVisible();
  await request.getByRole('button', { name: 'Make a new link' }).click();
  await page
    .getByRole('dialog', { name: `Preview: a new upload-page link for ${HUDA}` })
    .getByRole('button', { name: 'Make a new link' })
    .click();
  await expect(request.getByRole('textbox', { name: 'Link to the upload page' })).toHaveValue(/\/r\//);
  expect(await linkOf(HUDA)).toEqual({ live: true, emails: 0, last: 'evidence_request.link_reissued' });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: HUDA })).toBeVisible({ timeout: 30_000 });
  await expect(chip(page, 'Sent by email')).toBeVisible();
});
