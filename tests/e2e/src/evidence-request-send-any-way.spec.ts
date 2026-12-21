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

// AIV-P2-163 (send any way), J2: one person's evidence request goes by Credalent's email, or by a link the recruiter
// copies or shares on WhatsApp and then confirms with "I sent it"; an email that could not be sent reads "Not sent" with
// "Try again". A workspace of its own, whose creator is its admin, with sending on (OUTBOUND): Anjali Iyer and Rana Malik
// have an email on file, Priya Nair too. No fixture answers the draft, so the template stands in and is rewritten first.
// The queue failure itself, and the held reminders, are proven on PostgreSQL (tests/integration evidence-requests and
// evidence-follow-ups); here the send is cut off on its way, as a lost connection would.

const ANJALI = 'Anjali Iyer';
const RANA = 'Rana Malik';
const PRIYA = 'Priya Nair';
const GENERIC = 'You have been asked for a few details about your job application. Open your private link: ';
let creator: string;
let workspaceId: string;
let jobId: string;
const people = new Map<string, string>();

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
  creator = `ap+send-any-way-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Send any way ${stamp}`);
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
        description: 'Senior AI Engineer, synthetic e2e job for sending an evidence request any way.',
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
      for (const [i, name] of [ANJALI, RANA, PRIYA].entries()) {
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
        const address = `${name.toLowerCase().replaceAll(' ', '.')}@example.com`;
        await ctx.tx.execute(sql`update candidates.person set emails = array[${address}] where id = ${personId}`);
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
        people.set(name, personId);
      }
    });
  } finally {
    await db.$client.end();
  }
});

/** The person's open request as stored: status, channel, and its emails by status (a held one is never sent). */
const stored = async (name: string) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      const [row] = await tx.execute<{ id: string; status: string; channel: string }>(
        sql`select id, status, sent_channel as channel from evidence.request
          where candidate_id = ${people.get(name) ?? ''} and job_id = ${jobId} and status <> 'closed'`,
      );
      const emails = await tx.execute<{ status: string }>(
        sql`select status from notifications.message where caused_by::text = ${row?.id ?? ''} order by status`,
      );
      return { status: row?.status, channel: row?.channel, emails: emails.map((e) => e.status) };
    });
  } finally {
    await db.$client.end();
  }
};

/** Opens the person's preview from their profile by keyboard and rewrites the template in the recruiter's words. */
async function openPreview(page: Page, name: string) {
  await signIn(page, { email: creator });
  await page.goto(`/app/candidates/${people.get(name)}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Request evidence', exact: true }).first().focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: `Preview: evidence request to ${name}` });
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await card
    .getByRole('textbox', { name: 'Message' })
    .fill(`Hi ${name.split(' ')[0]}, could you share the Arabic evaluation set you built?`);
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
  return card;
}

test('Scenario Outline: Copy link, then "I sent it": Sent by link, its reminders held for her email, keyboard and axe in light and dark', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const card = await openPreview(page, ANJALI);
  // "Copy link" sits beside "Send request".
  await expect(card.getByRole('button', { name: 'Send request' })).toBeEnabled();
  const copy = card.getByRole('button', { name: 'Copy link' });
  await copy.focus();
  await page.keyboard.press('Enter');
  const step = page.getByRole('dialog', { name: `Send the link to ${ANJALI} yourself` });
  const link = await step.getByRole('textbox', { name: 'Link to the upload page' }).inputValue();
  expect(new URL(link).pathname).toMatch(/^\/r\/[A-Za-z0-9_-]{43,}$/);
  // Scenario "The shared text carries no personal data".
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${GENERIC}${link}`);
  await expect(step.getByText('Text and link copied.')).toBeVisible();
  await expect(step).toContainText(
    'If they do not answer, Credalent reminds them by email after 2 days, at most twice, then shows Quiet.',
  );
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  // Copying sent nothing.
  expect(await stored(ANJALI)).toEqual({ status: 'draft', channel: 'email', emails: [] });
  await step.getByRole('button', { name: 'I sent it' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toContainText(
    `Evidence request sent to ${ANJALI}.`,
  );
  // Sent by link; her request email is held, never sent, so its two reminders reach her address on file.
  expect(await stored(ANJALI)).toEqual({ status: 'sent', channel: 'link', emails: ['held'] });
  await page.reload();
  await expect(page.getByText('Sent by link', { exact: true })).toBeVisible({ timeout: 30_000 });
});

test('Scenario: Share on WhatsApp opens wa.me with the text only, no number and no name; Back sends nothing', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const card = await openPreview(page, RANA);
  await card.getByRole('button', { name: 'Share on WhatsApp' }).click();
  const step = page.getByRole('dialog', { name: `Send the link to ${RANA} yourself` });
  const whatsApp = step.getByRole('link', { name: 'Share on WhatsApp' });
  // Chosen from "Share on WhatsApp", its link is the next step.
  await expect(whatsApp).toBeFocused();
  const link = await step.getByRole('textbox', { name: 'Link to the upload page' }).inputValue();
  const href = (await whatsApp.getAttribute('href')) ?? '';
  expect(href).toBe(`https://wa.me/?text=${encodeURIComponent(`${GENERIC}${link}`)}`);
  expect(new URL(href).pathname).toBe('/');
  expect(decodeURIComponent(href)).not.toMatch(/Rana|Malik|@example\.com/);
  await expect(whatsApp).toHaveAttribute('target', '_blank');
  await step.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('dialog', { name: `Preview: evidence request to ${RANA}` })).toBeVisible();
  expect(await stored(RANA)).toEqual({ status: 'draft', channel: 'email', emails: [] });
});

test('Scenario: A request is Sent only when its email went: "Not sent" with "Try again", then Sent by email', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const card = await openPreview(page, PRIYA);
  // Let the message's own save land first, so the next server call is the send.
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).focus();
  await expect(card.getByText('Your edit is saved on the draft.')).toBeVisible();
  let cut = false;
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (!cut && request.method() === 'POST' && request.headers()['next-action']) {
      cut = true;
      return route.abort('connectionfailed');
    }
    return route.fallback();
  });
  await card.getByRole('button', { name: 'Send request' }).click();
  const alert = card.getByRole('alert');
  await expect(alert).toHaveText('Not sent That did not go through. Try again: a request is never sent twice.');
  expect(await stored(PRIYA)).toEqual({ status: 'draft', channel: 'email', emails: [] });
  await expectAccessible(page);
  await page.unrouteAll();
  const again = card.getByRole('button', { name: 'Try again' });
  await again.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toContainText(
    `Evidence request sent to ${PRIYA}.`,
  );
  expect(await stored(PRIYA)).toEqual({ status: 'sent', channel: 'email', emails: ['queued'] });
});
