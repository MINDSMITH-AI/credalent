import { createHash, randomBytes } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-470, J2: the work links in Tarek Mansour's CV (synthetic) on his profile for Engineering Manager, Platform, whose
// scoring guide is approved, so "Request evidence" has a competency to ask about (AIV-P1-466). No
// worker runs here, so the state the worker leaves is seeded: one CV link the reader found missing (404) and three
// past the cap of 5. The parse queueing them, the guarded fetch, the capped "Authorship unclear" source, RLS and the
// log line are proven on PostgreSQL in tests/integration/src/cv-parse.test.ts and link-read.test.ts.
// AIV-P1-500: that button asks for the work behind this very link, as its own request item; the candidate answers it on
// the upload page. The same-link-once rule, the guarded read of the answer, RLS and the audit entry are proven on
// PostgreSQL in tests/integration/src/request-link-item.test.ts. Serial.
test.describe.configure({ mode: 'serial' });
// shortcut: a read link's cited source on an evidence card needs a mapping run against an approved rubric; this spec
// covers the unread link only. Seed a mapped CV-link item here when the e2e harness gains a mapping fixture.
let recruiter: string;
let tarek: string;
let jobId: string;
let workspaceId: string;
const token = randomBytes(32).toString('base64url');
const TAREK = 'Tarek Mansour';
const GONE = 'https://portfolio.credalent.example/tarek/gone';

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+cv-links-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `CV links ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, createCandidateJobResolver(jobs));
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      jobId = (
        await jobs.createJob(ctx, {
          title: 'Engineering Manager, Platform',
          jobType: 'ai_llm_engineering',
          description: 'Engineering Manager, Platform, synthetic e2e job for CV work links.',
          synthetic: true,
        })
      ).id;
      const saved = await jobs.saveRubric(ctx, jobId, {
        successStatement: 'Runs a reliable platform with a team that ships.',
        competencies: [
          {
            name: 'Platform reliability',
            evidenceExpected: 'A case study or write-up of a reliability programme you led',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const fileId = crypto.randomUUID();
      tarek = (
        await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName: TAREK,
            identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [fileId],
        })
      ).personId;
      // An email on record, so the request is sent by email (the candidate has no address otherwise).
      await ctx.tx.execute(
        sql`update candidates.person set emails = array['tarek.mansour@example.com'] where id = ${tarek}`,
      );
      const cv = await evidence.requestCvParse(ctx, { candidateId: tarek, fileId, synthetic: true });
      await ctx.tx.execute(
        sql`update evidence.cv_parse set status = 'parsed', links_not_read = 3 where source_id = ${cv.sourceId}`,
      );
      const link = await evidence.requestLinkRead(ctx, {
        candidateId: tarek,
        url: GONE,
        label: 'Linked work',
        synthetic: true,
      });
      await ctx.tx.execute(
        sql`update evidence.link_read set via = 'cv', status = 'not_reachable', failure = 'not_found'
            where source_id = ${link.sourceId}`,
      );
    });
  } finally {
    await db.$client.end();
  }
});

async function profile(page: Page) {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto(`/app/candidates/${tarek}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name: TAREK })).toBeVisible();
}

const unread = (page: Page) =>
  page.getByRole('article', { name: 'Link listed, could not be read: the page was not found' });

const ITEM = 'Send the work behind this link, or a link we can open';

test('Scenario: An unreadable link counts zero and is offered as a request item, by keyboard', async ({ page }) => {
  await profile(page);
  const link = unread(page);
  await expect(link).toContainText(GONE);
  await expect(link).toContainText('Claim only');
  await expect(link).not.toContainText(/verified/i);
  await expect(page.getByText('3 more links in the CV were not read')).toBeVisible();
  await expectAccessible(page);
  const ask = link.getByRole('button', { name: 'Ask the candidate for this work another way' });
  await hydrated(ask);
  await ask.focus();
  await page.keyboard.press('Enter');
  // The request's own preview opens; nothing is sent until a person confirms (AGENTS.md 1.5).
  const preview = page.getByRole('region', { name: `Preview: evidence request to ${TAREK}` });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Not sent yet')).toBeVisible();
  // The item is listed, ticked, with the address the CV gave; the message names it without the address.
  const items = preview.getByRole('listitem').filter({ hasText: ITEM });
  await expect(items).toHaveCount(1);
  await expect(items.getByRole('checkbox', { name: ITEM })).toBeChecked();
  await expect(items).toContainText(GONE);
  const message = preview.getByRole('textbox', { name: 'Message' });
  await expect(message).toHaveValue(/a link in your CV we could not open/);
  await expect(message).not.toHaveValue(/credalent\.example/);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toBeHidden();
  // Asking about the same link again shows the same draft, with no second item for it.
  await ask.focus();
  await page.keyboard.press('Enter');
  await expect(preview.getByRole('listitem').filter({ hasText: ITEM })).toHaveCount(1);
  await preview.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Page was down');
  const send = preview.getByRole('button', { name: 'Send request' });
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toBeVisible();
  // The link's token as the email would carry it, so the next test can open the page (only its hash is stored).
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const hash = createHash('sha256').update(token).digest('hex');
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`update evidence.portal_token set token_hash = ${hash} where request_id in
        (select id from evidence.request where candidate_id = ${tarek})`),
    );
  } finally {
    await db.$client.end();
  }
});

test('Scenario: The candidate sees the link from his CV and answers with a new one (keyboard, axe)', async ({
  page,
}) => {
  await page.goto(`/r/${token}`);
  await expect(page.getByRole('heading', { level: 2, name: '1. A link in your CV we could not open' })).toBeVisible();
  await expect(page.getByText(GONE)).toBeVisible();
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  const field = page.getByRole('textbox', { name: 'Link to the work' });
  await field.focus();
  await page.keyboard.type('https://work.credalent.example/tarek/migration-write-up');
  await page.getByRole('button', { name: 'Send to the hiring team' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Thank you, Tarek.' })).toBeVisible();
  // The page's URL carries the opaque token only.
  expect(page.url()).not.toContain('credalent.example/tarek');
  expect(new URL(page.url()).pathname).toBe(`/r/${token}`);
});
