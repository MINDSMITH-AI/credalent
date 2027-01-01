import type { Page } from '@playwright/test';
import { portalPath } from '@credalent/evidence';
import { sql } from 'drizzle-orm';
import { signIn } from './auth.ts';
import { choose } from './choose.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { AP, asAp, statusOf } from './portalRequest.ts';

// AIV-P2-163 layer (c), steps of J2: the request form's "Practical facts" block. AP adds it to a request in the preview,
// Youssef Aziz answers it on the upload page with no account, and a held person gets a request of only questions and
// facts. The source guard, the held rule and the audit are proven against PostgreSQL in
// tests/integration/src/evidence-request-facts.test.ts. Synthetic cast only (seed.ts, AP's workspace "Demo").

/** Youssef's person id and the Senior AI Engineer job, with any open request of his closed. */
const youssef = () =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
      select (select id from candidates.person where display_name = 'Youssef Aziz') as "candidateId",
             (select id from jobs.job where title = 'Senior AI Engineer') as "jobId"`);
    const { candidateId = '', jobId = '' } = ids ?? {};
    const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
    if (open) await evidence.closeRequest(ctx, open.id);
    return { candidateId, jobId };
  });

const setHeld = (candidateId: string, jobId: string, held: boolean) =>
  asAp((ctx) =>
    ctx.tx.execute(
      sql`update intake.application set held = ${held} where person_id = ${candidateId} and job_id = ${jobId}`,
    ),
  );

/** Youssef's practical facts back to none, as the other specs expect them (the app role may update, never delete). */
const clearFacts = (candidateId: string, jobId: string) =>
  asAp((ctx) =>
    ctx.tx.execute(sql`update intake.practical_facts set notice_days = null, right_to_work = null, sources = '{}'
      where application_id = (select id from intake.application where person_id = ${candidateId} and job_id = ${jobId})`),
  );

const factsOf = (candidateId: string, jobId: string) =>
  asAp(async (ctx) => {
    const [row] = await ctx.tx.execute<{
      notice_days: number | null;
      right_to_work: string | null;
      sources: Record<string, { source: string }>;
    }>(sql`select f.notice_days, f.right_to_work, f.sources from intake.practical_facts f
      join intake.application a on a.id = f.application_id where a.person_id = ${candidateId} and a.job_id = ${jobId}`);
    return row;
  });

async function openRequest(page: Page, candidateId: string, jobId: string, name: string) {
  await page.goto(`/app/candidates/${candidateId}?job=${jobId}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const request = page.getByRole('button', { name: 'Request evidence', exact: true });
  await hydrated(request);
  await request.focus();
  await page.keyboard.press('Enter');
}

test('Scenario: The candidate answers the block without an account, and her answers are her practical facts', async ({
  page,
}) => {
  const { candidateId, jobId } = await youssef();
  const { requestId, token } = await asAp(async (ctx, evidence) => {
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId, questionsOnly: true });
    await evidence.saveRequestFacts(ctx, draft.id, ['notice', 'rightToWork']);
    const { portalToken } = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi Youssef, a few questions.', reason: 'Synthetic: practical facts', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return { requestId: draft.id, token: portalToken };
  });
  try {
    await page.goto(portalPath(token));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Youssef, a few questions about your application' }),
    ).toBeVisible();
    const block = page.getByRole('region', { name: /Practical details/ });
    await expect(block.getByText(/never change how your work is scored/)).toBeVisible();
    // Only the parts asked.
    await expect(block.getByText('Salary expectation, a month')).toHaveCount(0);
    const notice = block.getByLabel('Notice period, in days');
    await notice.focus();
    await page.keyboard.type('30');
    await choose(block.getByRole('combobox', { name: 'Right to work where the job is' }), 'yes');
    await page.getByRole('button', { name: 'Send to the hiring team' }).click();
    await expect.poll(() => statusOf(requestId)).toBe('answered');
    const facts = await factsOf(candidateId, jobId);
    expect(facts).toMatchObject({ notice_days: 30, right_to_work: 'yes' });
    expect(facts?.sources['noticeDays']?.source).toBe('candidate');
    // The path holds a random id that can contain these digits or letters.
    expect(new URL(page.url()).search + new URL(page.url()).hash).not.toMatch(/30|yes/);
  } finally {
    await clearFacts(candidateId, jobId);
  }
});

test('Scenario: The recruiter adds the block in the preview, and a held person gets a request of only questions and facts (keyboard)', async ({
  page,
}) => {
  const { candidateId, jobId } = await youssef();
  await setHeld(candidateId, jobId, true);
  try {
    await signIn(page, { email: AP });
    await openRequest(page, candidateId, jobId, 'Youssef Aziz');
    // Held: the work waits for "Assess fully", the recruiter's own questions do not.
    await expect(
      page.getByText('Youssef Aziz must be assessed first: the request asks about what their work does not show.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Ask your own questions instead' }).click();
    const card = page.getByRole('dialog', { name: 'Preview: evidence request to Youssef Aziz' });
    await expect(card).toBeVisible();
    await expect(
      card.getByText('Nothing about their work: only your own questions and the practical facts below.'),
    ).toBeVisible();
    const facts = card.getByRole('region', { name: 'Practical facts' });
    await facts.getByRole('checkbox', { name: 'Notice period' }).focus();
    await page.keyboard.press('Space');
    await expect(facts.getByText('Saved. Nothing was sent.')).toBeVisible();
    await expect(card.getByText(/Nothing is sent until you confirm/)).toBeVisible();
    await expectAccessible(page);
    // Nothing is sent until the confirm.
    const draft = await asAp((ctx, evidence) => evidence.getOpenRequest(ctx, candidateId, jobId));
    expect(draft).toMatchObject({ status: 'draft', items: [], factsAsked: ['notice'] });
    await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Notice period for the offer');
    await card.getByRole('button', { name: 'Send request', exact: true }).click();
    await expect.poll(() => statusOf(draft?.id ?? '')).toBe('sent');
  } finally {
    await setHeld(candidateId, jobId, false);
    await youssef();
  }
});
