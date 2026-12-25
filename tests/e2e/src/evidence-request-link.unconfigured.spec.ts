import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-204, J2 step 6 with outbound email off, as on dev and in the pilot (the "unconfigured" app): AP copies Maria
// Santos's upload-page link from her profile, sends it herself and confirms "I sent it" (AIV-P2-163); the candidate
// answers through it. Maria has one open claim (a CV line) on Senior AI Engineer in AP's workspace "Demo" (seed.ts), and no
// other spec makes a request for her. This app has no fake model, so the template stands in and is rewritten first.
const AP = 'ap@example.com';
const MARIA = 'Maria Santos';
const MESSAGE = 'Hi Maria, could you share a link to the merchant help assistant you shipped?';
const CLAIM = 'Shipped a merchant help assistant used by 300 merchants.';
// AIV-P1-346: a dead link is a 404 with one neutral line, whatever the reason.
const GONE = 'Ask the person who sent it for a new link.';
// AIV-P2-163: the one generic line copied and shared with the link; it names no one.
const GENERIC = 'You have been asked for a few details about your job application. Open your private link: ';
const DISCLOSURE =
  '\n\nCredalent uses AI to summarise evidence for the recruiter. A person makes every decision. Your recruiter may review this summary in ChatGPT or Claude.';

/** Runs `work` as AP in Demo, on its own connection. */
async function asAp<T>(work: (ctx: WorkspaceContext, evidence: EvidenceContract) => Promise<T>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const userId = user?.id ?? '';
    const workspaceId = (await workspaces.activeWorkspace(userId)) ?? '';
    return await workspaces.withWorkspace({ userId }, workspaceId, (ctx) =>
      work(ctx, createEvidence(workspaces, audit)),
    );
  } finally {
    await db.$client.end();
  }
}

/** Maria's and the job's ids, with any open request closed, so each test starts from "Request evidence". */
const freshMaria = () =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
      select (select id from candidates.person where display_name = ${MARIA}) as "candidateId",
             (select id from jobs.job where title = 'Senior AI Engineer') as "jobId"`);
    const { candidateId = '', jobId = '' } = ids ?? {};
    // Her seeded CV line is not an open claim for this job; this one is, recorded once.
    const [held] = await ctx.tx.execute(
      sql`select 1 from evidence.item where candidate_id = ${candidateId} and excerpt = ${CLAIM}`,
    );
    if (!held) {
      const [competency] = await ctx.tx.execute<{ id: string }>(sql`
        select c.id from jobs.competency c join jobs.rubric_version v on v.id = c.rubric_version_id
        where v.job_id = ${jobId} and c.name = 'LLM systems in production' limit 1`);
      await evidence.recordEvidence(ctx, {
        candidateId,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: new Date('2026-11-14T08:00:00.000Z'),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: CLAIM,
            excerptSpan: 'page 1',
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim until a document or a second source supports it.',
            competencies: [{ jobId, competencyId: competency?.id ?? '', level: 3 }],
          },
        ],
        synthetic: true,
      });
    }
    const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
    if (open) await evidence.closeRequest(ctx, open.id);
    return { candidateId, jobId };
  });

/** Maria's open request as stored: status, channel, follow-ups, and the emails queued for it. */
const stored = (candidateId: string, jobId: string) =>
  asAp(async (ctx) => {
    const [row] = await ctx.tx.execute<{ id: string; status: string; channel: string; followUps: number }>(sql`
      select id, status, sent_channel as channel, follow_up_max_count as "followUps" from evidence.request
      where candidate_id = ${candidateId} and job_id = ${jobId} and status <> 'closed'`);
    const [emails] = await ctx.tx.execute<{ n: number }>(
      sql`select count(*)::int as n from notifications.message where caused_by::text = ${row?.id ?? ''}`,
    );
    return { status: row?.status, channel: row?.channel, followUps: row?.followUps, emails: emails?.n };
  });

/** Opens the request preview from Maria's profile, rewrites the template and copies its link by keyboard. */
async function copyLink(page: Page, { candidateId, jobId }: { candidateId: string; jobId: string }) {
  await page.goto(`/app/candidates/${candidateId}?job=${jobId}`);
  // The header's button; Maria's listed GitHub profile claim carries its own (AIV-P1-179).
  await page.getByRole('button', { name: 'Request evidence', exact: true }).first().click();
  const card = page.getByRole('dialog', { name: `Preview: evidence request to ${MARIA}` });
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send request' })).toHaveCount(0);
  // AIV-P1-210: her CV lists a GitHub profile that could not be read (seed.ts): its own item, after her claim, which
  // AP keeps; the message no longer carries a separate sentence about it.
  const items = card.getByRole('region', { name: 'What it asks for' });
  // AIV-P1-187: her repositories are held at Medium for want of a login (seed.ts), so the login is asked last.
  // Each row by position, on the element that holds its ask: the claim's row also holds "What to ask for" (AIV-P1-561).
  const rows = items.getByRole('listitem');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0).getByText(`“${CLAIM}”`, { exact: true })).toBeVisible();
  // AIV-P1-564: an open claim no longer hides the three must-haves with nothing on file.
  for (const n of [1, 2, 3]) await expect(rows.nth(n)).toContainText('We would like to see work for');
  await expect(rows.nth(4)).toHaveText('A public repository of your own work');
  await expect(rows.nth(5)).toHaveText('Prove your GitHub account');
  await expect(items.getByRole('checkbox', { name: 'A public repository of your own work' })).toBeChecked();
  await expect(card.getByRole('textbox', { name: 'Message' })).not.toHaveValue(/GitHub profile we could not open/);
  await card.getByRole('textbox', { name: 'Message' }).fill(MESSAGE);
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
  // AIV-P1-286: why it goes by link.
  await expect(card).toContainText('Sending email is off here.');
  const confirm = card.getByRole('button', { name: 'Copy link' });
  await confirm.focus();
  await page.keyboard.press('Enter');
  const step = page.getByRole('dialog', { name: `Send the link to ${MARIA} yourself` });
  const link = await step.getByRole('textbox', { name: 'Link to the upload page' }).inputValue();
  expect(new URL(link).pathname).toMatch(/^\/r\/[A-Za-z0-9_-]{43,}$/);
  // Scenario "The shared text carries no personal data": the generic line and the link, never her name or the message.
  await expect(step.getByRole('textbox', { name: 'Text to send, with the link' })).toHaveValue(
    `${GENERIC}${link}${DISCLOSURE}`,
  );
  return { step, link };
}

/** "I sent it": the request is sent by the link shown. */
async function sentIt(page: Page, step: Awaited<ReturnType<typeof copyLink>>['step']) {
  await step.getByRole('button', { name: 'I sent it' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Evidence request sent' })).toContainText(
    `Evidence request sent to ${MARIA}.`,
  );
}

test('Scenario Outline: Copy link, then "I sent it": sent by link, nothing queued, and the candidate answers through it', async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const maria = await freshMaria();
  await signIn(page, { email: AP });
  const { step, link } = await copyLink(page, maria);
  // "Copy link" copied the generic text and the link at once.
  await expect(step.getByText('Text and link copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${GENERIC}${link}${DISCLOSURE}`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('Maria');
  await expectAccessible(page);
  // Copying sends nothing: still a draft, and the link opens nothing until "I sent it".
  expect(await stored(maria.candidateId, maria.jobId)).toMatchObject({ status: 'draft', emails: 0 });
  const early = await browser.newPage();
  try {
    await early.goto(link);
    await expect(early.getByText(GONE)).toBeVisible();
  } finally {
    await early.close();
  }
  await sentIt(page, step);
  // Sent by the person: nothing queued; the workspace's follow-up policy is kept, and with sending off it goes Quiet.
  expect(await stored(maria.candidateId, maria.jobId)).toEqual({
    status: 'sent',
    channel: 'link',
    followUps: 2,
    emails: 0,
  });

  // Scenario: The candidate answers through the copied link, with no account.
  const candidate = await browser.newPage();
  try {
    await candidate.goto(link);
    await expect(candidate.getByRole('heading', { level: 1 })).toHaveText(
      'Maria, show us work for 6 things the job needs',
    );
    const asks = candidate.getByRole('region').filter({ hasText: 'What would show it:' });
    await expect(asks).toHaveCount(3);
    for (const ask of await asks.all())
      await ask
        .getByRole('checkbox', { name: 'I cannot share this. I would rather walk through it in the interview.' })
        .check();
    await candidate
      .getByRole('region')
      .filter({ hasText: CLAIM })
      .getByRole('textbox', { name: 'Link to the work' })
      .fill('https://work.credalent.example/maria/assistant');
    // AIV-P1-210: the listed-profile slot, answered with the interview choice.
    await candidate
      .getByRole('region', { name: '5. A public repository of your own work' })
      .getByRole('checkbox', { name: 'I cannot share this. I would rather walk through it in the interview.' })
      .check();
    // AIV-P2-111: the request asks her to prove her account, and it cannot be sent without that. This app has no GitHub
    // settings, so she is told, and can still send what she answered.
    await candidate.getByRole('button', { name: 'Sign in with GitHub' }).click();
    await expect(candidate.getByText(/GitHub sign-in is unavailable/)).toBeVisible();
    await candidate.getByRole('button', { name: 'Send to the hiring team' }).click();
    await expect(candidate.getByText(/^Thank you, Maria\./)).toBeVisible();
  } finally {
    await candidate.close();
  }
  expect((await stored(maria.candidateId, maria.jobId)).status).toBe('answered');
});

test('Scenario: A lost link is replaced, never shown again: the old link opens nothing, the new one the upload page', async ({
  page,
  browser,
}) => {
  const maria = await freshMaria();
  await signIn(page, { email: AP });
  const { step, link: lost } = await copyLink(page, maria);
  await sentIt(page, step);

  await page.getByRole('button', { name: 'Request evidence', exact: true }).first().click();
  await expect(
    page.getByRole('dialog', { name: `Evidence request to ${MARIA}` }).getByText('Sent by link', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Make a new link' }).click();
  const card = page.getByRole('dialog', { name: `Preview: a new upload-page link for ${MARIA}` });
  await card.getByRole('button', { name: 'Make a new link' }).click();
  const fresh = await page
    .getByRole('dialog', { name: `Evidence request to ${MARIA}` })
    .getByRole('textbox', { name: 'Link to the upload page' })
    .inputValue();
  expect(fresh).not.toBe(lost);

  const candidate = await browser.newPage();
  try {
    await candidate.goto(lost);
    await expect(candidate.getByText(GONE)).toBeVisible();
    await candidate.goto(fresh);
    await expect(candidate.getByRole('button', { name: 'Send to the hiring team' })).toBeVisible();
  } finally {
    await candidate.close();
  }
});
