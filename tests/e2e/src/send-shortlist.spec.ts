import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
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
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-268: "Send the shortlist" in Simple mode (board S.6) on its own agency workspace: the job "QA Automation
// Engineer" for Falcon Pay, whose hiring owner is Huda Client, with Priya Nair, Daniel Novak and Hessa Al Mazrouei
// (corroborated work: "Interview") and Fatima Al Hammadi (submitted work only: "Verify first"). Outbound email is on in
// this harness. Serial: the send and the undo follow the preview. The rules are unit-tested (domain/send.test.ts), the
// page's states component-tested (SendShortlist.test.tsx), the client's page walked by client-share.spec.ts, who may
// send in context.test.ts, and the undo and reminder proven against PostgreSQL (tests/integration/src/send-shortlist.test.ts). Synthetic cast only (personas.md, epic #958's mapping).
test.describe.configure({ mode: 'serial' });

const PEOPLE = [
  ['Priya Nair', 'corroborated'],
  ['Daniel Novak', 'corroborated'],
  ['Hessa Al Mazrouei', 'corroborated'],
  ['Fatima Al Hammadi', 'submitted'],
] as const;
let recruiter: string;
let huda: string;
let workspaceId: string;
let jobId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `layla+send-${stamp}@example.com`;
  huda = `huda+send-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Gulf Talent ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const hudaId = await syntheticUser(db, huda);
    // Named as the job's client contact.
    await db.execute(sql`update identity."user" set display_name = 'Huda Client' where id = ${hudaId}`);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      await workspaces.setWorkspaceType(ctx, 'agency');
      const client = await workspaces.addClient(ctx, 'Falcon Pay');
      await ctx.tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status)
          values (${workspaceId}, ${hudaId}, 'hiring_owner', 'active')`,
      );
      const job = await jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'QA Automation Engineer, synthetic e2e job for sending a shortlist.',
        clientId: client.id,
        hiringOwnerUserId: hudaId,
        synthetic: true,
      });
      jobId = job.id;
      await workspaces.grantJobAccess(ctx, { userId: hudaId, jobId });
      const saved = await jobs.saveRubric(ctx, jobId, {
        successStatement: 'Keeps releases safe.',
        competencies: [
          {
            name: 'Automated test suites',
            evidenceExpected: 'A test suite they wrote',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, jobId);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, [name, provenance]] of PEOPLE.entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId,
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
            label: 'test-suite',
            url: 'https://code.credalent.example/candidate/test-suite',
            blobFileId: null,
            capturedAt: new Date('2026-11-10T08:00:00.000Z'),
            checkedAt: new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: 'Commit history',
          },
          items: [
            {
              excerpt: 'wrote the regression suite',
              excerptSpan: null,
              provenance,
              strength: 'strong',
              limit: 'Shows the tests, not how they were used.',
              competencies: [{ jobId, competencyId: rubric.competencies[0]?.id ?? '', level: 4 }],
            },
          ],
          synthetic: true,
        });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
        });
      }
    });
  } finally {
    await db.$client.end();
  }
});

/** What sending wrote in this spec's workspace. */
async function stored() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      const n = async (query: ReturnType<typeof sql>) => Number((await tx.execute<{ n: number }>(query))[0]?.n);
      return {
        links: await n(sql`select count(*)::int as n from decisions.pack_share`),
        live: await n(sql`select count(*)::int as n from decisions.pack_share where revoked_at is null`),
        emails: await n(sql`select count(*)::int as n from notifications.message where status = 'queued'`),
        cancelled: await n(sql`select count(*)::int as n from notifications.message where status = 'cancelled'`),
        shared: await n(sql`select count(*)::int as n from audit.entry where action = 'pack.shared'`),
        undone: await n(sql`select count(*)::int as n from audit.entry where action = 'pack.share_undone'`),
      };
    });
  } finally {
    await db.$client.end();
  }
}

async function openSend(page: Page) {
  await signIn(page, { email: recruiter });
  await page.goto(`/app/jobs/${jobId}/pack`);
  // Under the Decision tab's H2 (AIV-P1-694).
  const heading = page.getByRole('heading', { level: 3, name: 'Send the shortlist to Falcon Pay' });
  await expect(heading).toBeVisible();
  // A note typed before React hydrates is wiped by hydration, so the preview would show none.
  await hydrated(heading);
}
// The button shows before the page hydrates under next dev; a click that early does nothing, so click until the form opens.
async function sendAnother(page: Page) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Send another shortlist' }).click({ timeout: 2000 });
    await expect(page.getByRole('button', { name: /^Preview as / })).toBeVisible({ timeout: 2000 });
  }).toPass();
}
/** "Send to {name}" opens the preview-confirm card (AIV-P1-477); its own Send is the only thing that shares. */
async function confirmSend(page: Page, name = 'Huda Client') {
  await page.getByRole('button', { name: `Send to ${name}` }).click();
  const card = page.getByRole('dialog', { name: `Preview: send the shortlist to ${name}` });
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Client review');
  await card.getByRole('button', { name: `Send to ${name}` }).click();
  await expect(card).toBeHidden();
}
// A person's tick, never their "Recommend … to the client" box (AIV-P1-471).
const box = (page: Page, name: string) => page.getByRole('checkbox', { name: new RegExp(`^(?!Recommend ).*${name}`) });

test('Scenario: Nothing is shared until she sends from the preview; then the link, the delayed email and the audit', async ({
  page,
}) => {
  await openSend(page);
  // The only address on the page is the recipient's.
  expect((await page.getByRole('main').innerText()).match(/@example\.com/g)).toHaveLength(1);
  const note = 'Hi Huda, here are the 3 strongest of 21 for the QA role. One click on each tells me who to book.';
  await page.getByRole('textbox', { name: 'Your note to the client' }).fill(note);
  // AIV-P1-471: nobody is recommended until she says so; Daniel Novak, ticked "Recommend", leads the client's page.
  const recommend = page.getByRole('checkbox', { name: 'Recommend Daniel Novak to the client' });
  await expect(recommend).not.toBeChecked();
  await recommend.check();
  // AIV-P1-477 "Sending needs a confirm": the card names who, to whom and the link, and shares nothing yet.
  await page.getByRole('button', { name: 'Send to Huda Client' }).click();
  const card = page.getByRole('dialog', { name: 'Preview: send the shortlist to Huda Client' });
  // AIV-P1-517 "The send waits for a reason".
  await expect(card.getByRole('button', { name: 'Send to Huda Client' })).toBeDisabled();
  await expect(card).toContainText(/To: huda\+send-\d+@example\.com/);
  await expectAccessible(page);
  expect(await stored()).toMatchObject({ links: 0, emails: 0, shared: 0 });
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Client review');
  await card.getByRole('button', { name: 'Send to Huda Client' }).click();
  await expect(
    page.getByRole('heading', { name: 'Sent. We will tell you the moment Huda Client answers.' }),
  ).toBeVisible();
  const progress = page.getByRole('list', { name: 'Progress' });
  await expect(progress).toContainText(/Sent\s*Today \d\d:\d\d/);
  await expect(progress).toContainText(/Opened\s*Not yet/);
  await expect(progress).toContainText(/Decided\s*0 of 3/);
  await expect(progress).toContainText(/Interviews booked\s*0/);
  expect(await stored()).toMatchObject({ links: 1, live: 1, emails: 1, shared: 1 });
  // The token is in no page URL.
  expect(page.url()).not.toContain('/share/');
  // AIV-P1-477 "Copy the client link": shown once, copied by its button, and it opens the client's page.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const copy = page.getByRole('button', { name: 'Copy the link for Huda Client' });
  await copy.click();
  await expect(copy).toHaveText('Copied');
  const link = await page.getByRole('textbox', { name: 'Link to send to Huda Client' }).inputValue();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  const client = await page.context().newPage();
  expect((await client.goto(new URL(link).pathname))?.status()).toBe(200);
  await expect(client.getByText('Daniel Novak').first()).toBeVisible();
  await client.close();
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [row] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ wait: number; remind: boolean }>(
        sql`select extract(epoch from o.next_attempt_at - s.shared_at)::int as wait, s.remind
          from decisions.pack_share s join notifications.message m on m.caused_by = s.id
          join notifications.outbox o on o.payload->>'messageId' = m.id::text`,
      ),
    );
    expect(row).toEqual({ wait: 30, remind: true });
    // The recommendation is stored on the share and audited with it, by opaque id.
    const [audit] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ recommended: string; view: string[] }>(
        sql`select a.after->>'recommended' as recommended, s.view->'recommended' as view
          from audit.entry a join decisions.pack_share s on s.id::text = a.after->>'shareId'
          where a.action = 'pack.shared'`,
      ),
    );
    expect(audit?.recommended).toMatch(/^[0-9a-f-]{36}$/);
    expect(audit?.view).toEqual([audit?.recommended]);
  } finally {
    await db.$client.end();
  }
});

test('Scenario: Undo send within 30 seconds: the link is revoked and the email cancelled', async ({ page }) => {
  await openSend(page);
  // Its own send, so the 30 seconds start here, whatever the test before took.
  await sendAnother(page);
  await confirmSend(page);
  const undo = page.getByRole('button', { name: 'Undo send' });
  await expect(undo).toBeVisible();
  const before = await stored();
  await undo.click();
  await expect(page.getByText('Taken back. The links no longer open and no email was sent.')).toBeVisible();
  expect(await stored()).toMatchObject({
    live: before.live - 1,
    emails: before.emails - 1,
    cancelled: before.cancelled + 1,
    undone: before.undone + 1,
  });
});

test('Scenario: A second recipient gets a link of their own, then "Revoke link" and a new link', async ({ page }) => {
  await page.clock.install();
  await openSend(page);
  const before = await stored();
  // The earlier send is still live: start a new draft.
  await sendAnother(page);
  await box(page, 'Fatima Al Hammadi').check();
  await page.getByRole('button', { name: '+ Add someone in copy' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Falcon Pay CTO');
  await page.keyboard.press('Tab');
  await page.keyboard.type('cto@example.com');
  await confirmSend(page);
  await expect(page.getByRole('button', { name: 'Undo send' })).toBeVisible();
  expect(await stored()).toMatchObject({ live: before.live + 2, emails: before.emails + 2 });
  // After 30 seconds "Undo send" gives way to "Revoke link", one per person.
  await page.clock.fastForward(31_000);
  await expect(page.getByRole('button', { name: 'Undo send' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revoke link for Huda Client' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoke link for Falcon Pay CTO' })).toBeVisible();
  // AIV-P1-477 "issue a new one later": after its confirm the old link stops and the new one is shown to copy.
  const old = await page.getByRole('textbox', { name: 'Link to send to Falcon Pay CTO' }).inputValue();
  await page.getByRole('button', { name: 'Issue a new link for Falcon Pay CTO' }).click();
  const reissue = page.getByRole('dialog', { name: 'Preview: issue a new link for Falcon Pay CTO' });
  await reissue.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Client lost the email');
  await reissue.getByRole('button', { name: 'Issue a new link' }).click();
  await expect(reissue).toBeHidden();
  const fresh = page.getByRole('textbox', { name: 'Link to send to Falcon Pay CTO' });
  await expect(fresh).not.toHaveValue(old);
  const client = await page.context().newPage();
  await client.goto(new URL(old).pathname);
  await expect(client.getByText('This link does not work', { exact: false })).toBeVisible();
  await client.close();
});
