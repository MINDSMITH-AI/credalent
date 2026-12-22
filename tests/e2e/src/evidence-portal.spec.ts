import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { portalPath } from '@credalent/evidence';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { AP, asAp, sendToYoussef, statusOf } from './portalRequest.ts';
import { choose } from './choose.ts';

// AIV-P1-041, a step of J2: the candidate answers an evidence request on the upload portal, with no account. Youssef
// Aziz has two open claims on Senior AI Engineer in AP's workspace "Demo" (seed.ts); each test sends him a fresh request
// as AP would (AIV-P1-039's send, called on the module here) and opens its link. Sara's request stays the AIV-P1-038
// preview's draft. The file step of "Sharing a link and a file" is proven against Azurite in
// tests/integration/src/evidence-portal.test.ts; here a link is shared for each item.
const ARABIC_CLAIM = 'I built a Gulf Arabic evaluation set for our assistant.';
const COST_CLAIM = 'I cut cost per request by 40%.';
const DONE = 'Thank you, Youssef. Your evidence has gone to the hiring team for Senior AI Engineer.';
// AIV-P1-346: a dead link is a 404 with one neutral line, whatever the reason.
const GONE = 'Ask the person who sent it for a new link.';
const SENT = 'Your evidence has gone to the hiring team';

// Tests in this file share Youssef's one open request: like every file here (no fullyParallel), they run in order.

/** The item card whose claim is `claim`. */
const item = (page: Page, claim: string) => page.getByRole('region').filter({ hasText: claim });

test('Scenario: Opening the link: his two items, the request marked "opened", nothing else shown, axe passes', async ({
  page,
}) => {
  const { requestId, token } = await sendToYoussef();
  await page.goto(portalPath(token));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Youssef, show us the work behind two things you told us' }),
  ).toBeVisible();
  for (const claim of [ARABIC_CLAIM, COST_CLAIM]) {
    const card = item(page, claim);
    await expect(card.getByRole('textbox', { name: 'Link to the work' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Upload a file' })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Send to the hiring team' })).toBeVisible();
  // Scenario: Nothing beyond the request is visible: no score, ranking, recruiter or other candidate.
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/score|rank|of 100|Sara|Daniel|ap@example/i);
  // Never indexed, and the link is not sent on as a referrer.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  expect(await statusOf(requestId)).toBe('opened');
  await expectAccessible(page);
});

test('Scenario: Choosing to discuss in the interview, by keyboard only: that item needs no link, and the request counts as answered', async ({
  page,
}) => {
  const { requestId, token } = await sendToYoussef();
  await page.goto(portalPath(token));
  const send = page.getByRole('button', { name: 'Send to the hiring team' });
  // Nothing given: every item still needs something.
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toContainText(
    'For each item, add a link, a file or a note, or tick that you would rather walk through it in the interview.',
  );
  // AIV-P2-165 (WCAG 2.2 3.3.1): focus moves to the first empty item's link, and each empty item is marked at its field.
  const firstLink = page.getByRole('textbox', { name: 'Link to the work' }).first();
  await expect(firstLink).toBeFocused();
  await expect(firstLink).toHaveAttribute('aria-invalid', 'true');
  // One axe run at the journey's main (error) state; the dark sweep is the shared dark-sweep test (AGENTS.md 2.8).
  await expectAccessible(page);
  const arabic = item(page, ARABIC_CLAIM);
  await arabic.getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await expect(arabic.getByRole('checkbox')).toBeChecked();
  // Given, its mark clears; the other stays until it is given.
  await expect(arabic.getByRole('textbox', { name: 'Link to the work' })).not.toHaveAttribute('aria-invalid');
  await item(page, COST_CLAIM).getByRole('textbox', { name: 'Link to the work' }).focus();
  await page.keyboard.type('https://work.credalent.example/youssef/cost-per-request');
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: DONE })).toBeVisible();
  await expect(page.getByText('You will hear from the recruiter about next steps.')).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
  // Sent: the link now offers only "Delete what I sent" (AIV-P1-042), nothing to send again.
  await page.goto(portalPath(token));
  await expect(page.getByRole('heading', { level: 1, name: SENT })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to the hiring team' })).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

/** Youssef answers his fresh request through the module, as the portal's send does: a link and the interview choice. */
const answered = async () => {
  const { requestId, token } = await sendToYoussef();
  const [ids] = await asAp((ctx) =>
    ctx.tx.execute<{ cost: string; arabic: string }>(sql`
      select (select competency_id from evidence.request_item where request_id = ${requestId} and claim = ${COST_CLAIM})
               as cost,
             (select competency_id from evidence.request_item where request_id = ${requestId} and claim = ${ARABIC_CLAIM})
               as arabic`),
  );
  const portal = await import('@credalent/evidence/composition');
  const db = createDb(databaseUrl, { max: 2 });
  try {
    const sent = await portal
      .createEvidencePortal({
        db,
        readPerson: async () => null,
        readJobTitle: async () => null,
        readCompetencies: async () => [],
        cleanPortalFile: async () => false,
        workspaceActive: async () => true,
        deletePortalFiles: async () => 0,
        audit: createAudit(db),
      })
      .saveAnswers(
        token,
        [
          {
            competencyId: ids?.cost ?? '',
            link: 'https://work.credalent.example/youssef/cost',
            fileId: null,
            interview: false,
          },
          { competencyId: ids?.arabic ?? '', link: null, fileId: null, interview: true },
        ],
        true,
      );
    expect(sent).toBe('sent');
  } finally {
    await db.$client.end();
  }
  return { requestId, token };
};

test('Scenario: Deletion on request (AIV-P1-042): he asks, by keyboard, for what he sent to be deleted, and it is, audited without its contents', async ({
  page,
}) => {
  const { requestId, token } = await answered();
  await page.goto(portalPath(token));
  await expect(page.getByRole('heading', { level: 1, name: SENT })).toBeVisible();
  await page.getByRole('button', { name: 'Delete what I sent' }).focus();
  await page.keyboard.press('Enter');
  // Asked first; "Keep it" goes back, and nothing is deleted.
  await expect(page.getByRole('group', { name: 'Delete what you sent? This cannot be undone.' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await page.getByRole('button', { name: 'Delete what I sent' }).click();
  await page.getByRole('button', { name: 'Delete it' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'What you sent has been deleted.' })).toBeVisible();
  const [left] = await asAp((ctx) =>
    ctx.tx.execute<{ answers: number; audits: number; after: string }>(sql`
        select (select count(*)::int from evidence.request_answer where request_id = ${requestId}) as answers,
               (select count(*)::int from audit.entry where action = 'evidence_request.submission_deleted'
                  and subject_id = ${requestId}) as audits,
               (select after::text from audit.entry where action = 'evidence_request.submission_deleted'
                  and subject_id = ${requestId} limit 1) as after`),
  );
  expect(left).toMatchObject({ answers: 0, audits: 1 });
  expect(left?.after).not.toMatch(/work\.credalent\.example|cost/);
  // Opened again, the link says it was deleted and offers nothing more.
  await page.goto(portalPath(token));
  await expect(page.getByText('What you sent has been deleted.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete what I sent' })).toHaveCount(0);
});

test('Scenario: The recruiter is told (AIV-P1-042): once his answers are read, My desk shows "Youssef Aziz answered your evidence request"', async ({
  page,
}) => {
  const { requestId } = await answered();
  await signIn(page, { email: AP });
  // Not before processing finishes: the worker has not turned his answers into evidence yet.
  await page.goto('/app');
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  await expect(page.getByText('Youssef Aziz answered your evidence request')).toHaveCount(0);
  // The worker's step (evidence.request.answered), as it records it: this harness runs no worker.
  await asAp((ctx) => ctx.tx.execute(sql`update evidence.request set ingested_at = now() where id = ${requestId}`));
  await page.goto('/app');
  // AIV-P1-266: an action card on My desk.
  await expect(page.getByText('Youssef Aziz answered your evidence request')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Youssef Aziz answered your evidence request' });
  await expect(row).toContainText('Senior AI Engineer');
  await row.getByRole('link', { name: 'Review the answer from Youssef Aziz' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/candidates\/[0-9a-f-]{36}\?job=[0-9a-f-]{36}$/);
});

test('Scenario: Sharing a link: a link for each item, sent to the hiring team', async ({ page }) => {
  const { requestId, token } = await sendToYoussef();
  await page.goto(portalPath(token));
  await item(page, ARABIC_CLAIM)
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://work.credalent.example/youssef/gulf-arabic-eval');
  await item(page, COST_CLAIM)
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://work.credalent.example/youssef/cost-dashboard');
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
});

test('Scenario: The upload page note (AIV-P1-286): a note answers an item, by keyboard, and is stored as his answer', async ({
  page,
}) => {
  const { requestId, token } = await sendToYoussef();
  await page.goto(portalPath(token));
  const note = 'I wrote the Gulf Arabic set with two annotators and measured agreement before each release.';
  const field = item(page, ARABIC_CLAIM).getByRole('textbox', { name: 'A short note on how you did it (optional)' });
  await expect(field).toHaveAccessibleDescription(
    'Up to 2,000 characters. A note is read as your own account until the work behind it is seen.',
  );
  await field.focus();
  await page.keyboard.type(`  ${note}  `);
  await item(page, COST_CLAIM)
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://work.credalent.example/youssef/cost-dashboard');
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
  const notes = await asAp(async (ctx) =>
    [
      ...(await ctx.tx.execute<{ note: string | null }>(
        sql`select note from evidence.request_answer where request_id = ${requestId} and note is not null`,
      )),
    ].map((r) => r.note),
  );
  expect(notes).toEqual([note]);
});

test('Scenario: Save and finish later: the link is still there when he opens the link again', async ({ page }) => {
  const { requestId, token } = await sendToYoussef();
  await page.goto(portalPath(token));
  const link = 'https://work.credalent.example/youssef/gulf-arabic-eval';
  await item(page, ARABIC_CLAIM).getByRole('textbox', { name: 'Link to the work' }).fill(link);
  await page.getByRole('button', { name: 'Save and finish later' }).click();
  await expect(page.getByText('Saved. Open the link in the email again to finish.')).toBeVisible();
  await page.goto(portalPath(token));
  await expect(item(page, ARABIC_CLAIM).getByRole('textbox', { name: 'Link to the work' })).toHaveValue(link);
  expect(await statusOf(requestId)).toBe('opened');
});

test('Scenario: Expired or wrong link: the safe message, and no candidate or job name', async ({ page }) => {
  const { token } = await sendToYoussef();
  await asAp((ctx) =>
    ctx.tx.execute(sql`update evidence.portal_token set expires_at = now() - interval '1 day'
      where token_hash = encode(sha256(${token}::bytea), 'hex')`),
  );
  for (const link of [portalPath(token), portalPath('A'.repeat(43)), portalPath('not-a-token')]) {
    expect((await page.goto(link))?.status()).toBe(404);
    await expect(page.getByText(GONE)).toBeVisible();
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/Youssef|Senior AI Engineer|Gulf Arabic/);
  }
  await expectAccessible(page);
});

test('Scenario: See what she will see (AIV-P1-038): the portal in preview mode with her one item and no submit button', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('link', { name: 'Sara Al Qahtani', exact: true })
    .click();
  await page.getByRole('button', { name: 'Request evidence', exact: true }).click();
  const preview = page.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' });
  await expect(preview).toBeVisible();
  const reason = preview.getByRole('textbox', { name: 'Reason, recorded in the audit log' });
  await reason.fill('Checking the page before I send it.');
  await preview.getByRole('link', { name: 'see what Sara will see' }).focus();
  // A new tab, so the dialog and its unsent draft stay where the recruiter left them.
  const opened = page.waitForEvent('popup');
  await page.keyboard.press('Enter');
  const tab = await opened;
  await expect(tab).toHaveURL(/\/app\/jobs\/[0-9a-f-]{36}\/requests\/[0-9a-f-]{36}\/preview$/);
  const requestId = tab.url().split('/').at(-2) ?? '';
  // In the app the job title is the one H1, so the portal's own title is an H2 here (AIV-P1-694).
  await expect(tab.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
  await expect(
    tab.getByRole('heading', { level: 2, name: 'Sara, show us the work behind one thing you told us' }),
  ).toBeVisible();
  await expect(
    tab.getByRole('region').filter({ has: tab.getByRole('textbox', { name: 'Link to the work' }) }),
  ).toHaveCount(1);
  await expect(tab.getByRole('button', { name: 'Send to the hiring team' })).toHaveCount(0);
  await expect(tab.getByRole('button', { name: 'Save and finish later' })).toHaveCount(0);
  // The dialog is as she left it (AIV-P1-722).
  await expect(reason).toHaveValue('Checking the page before I send it.');
  // Nothing is recorded: still a draft, never opened.
  expect(await statusOf(requestId)).toBe('draft');
});

/** Sara's open request for Senior AI Engineer (a draft, made if the preview spec has not made it yet) and another job. */
const saraRequest = () =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string; otherJobId: string }>(sql`
      select (select id from candidates.person where display_name = 'Sara Al Qahtani' and merged_into_id is null)
               as "candidateId",
             (select id from jobs.job where workspace_id = ${ctx.workspaceId} and title = 'Senior AI Engineer') as "jobId",
             (select id from jobs.job where workspace_id = ${ctx.workspaceId} and title = 'Staff Backend Engineer')
               as "otherJobId"`);
    const { candidateId = '', jobId = '', otherJobId = '' } = ids ?? {};
    const open =
      (await evidence.getOpenRequest(ctx, candidateId, jobId)) ??
      (await evidence.createDraftRequest(ctx, { candidateId, jobId }));
    return { requestId: open.id, jobId, otherJobId };
  });

const FORBIDDEN = 'Ask your workspace admin.';
// The jobs area's 404 (app/jobs/(job)/not-found.tsx), which a page's notFound() reaches too.
const NOT_FOUND = 'Job not found';
const previewOf = (jobId: string, requestId: string) => `/app/jobs/${jobId}/requests/${requestId}/preview`;

// SAFETY: mutation check: removed `authorize(ctx, 'candidate.view')` from getRequest -> the hiring owner's case failed
// (the interviewer, granted no job, is refused by the job layout first)
for (const [who, email, name] of [
  ["the job's hiring owner", 'head.engineering@example.com', 'Head of Engineering'],
  ['an interviewer', 'noor.panel@example.com', 'noor.panel'],
] as const)
  test(`the preview is refused to ${who}: the 403 page, and nothing of the request`, async ({ page }) => {
    const { requestId, jobId } = await saraRequest();
    await signIn(page, { email, name });
    await page.goto(previewOf(jobId, requestId));
    await expect(page.getByText(FORBIDDEN, { exact: true })).toBeVisible();
    await expect(page.getByText('show us the work')).toHaveCount(0);
  });

// SAFETY: mutation check: dropped `request?.jobId === jobId` from loadPortalPreview -> this test failed
test("the preview of a request under another job, or from another workspace's member, is not found", async ({
  page,
}) => {
  const { requestId, jobId, otherJobId } = await saraRequest();
  await signIn(page, { email: AP });
  await page.goto(previewOf(otherJobId, requestId));
  await expect(page.getByRole('heading', { level: 1, name: NOT_FOUND })).toBeVisible();
  // Alex runs another workspace ("Demo Hiring Co"): AP's job and request do not exist there.
  await page.context().clearCookies();
  await signIn(page, { email: 'alex@example.com', name: 'Alex Recruiter' });
  await page.goto(previewOf(jobId, requestId));
  await expect(page.getByRole('heading', { level: 1, name: NOT_FOUND })).toBeVisible();
  await expect(page.getByText('show us the work')).toHaveCount(0);
});

// AIV-P3-013, journey J5 step 11: the same request with a candidate account. Youssef never applied on the candidate site.
const LINK_CONSENT =
  'I agree that this hiring team may see what I send and link it to my Credalent account. I can ask for it to be deleted.';
const INTERVIEW = 'I cannot share this. I would rather walk through it in the interview.';

/**
 * A new candidate account, signed in; each test uses its own address, so none starts out linked. `email` is the one on
 * the person's record, for the test that links at once (AIV-P1-409).
 */
async function candidateAccount(
  page: Page,
  fullName: string,
  email = `portal.${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`,
) {
  await page.goto('/candidates/signup');
  await page.getByRole('button', { name: 'Create free account', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill(fullName);
  await choose(page.getByLabel('What kind of work do you do?'), { label: 'AI and LLM engineering' });
  await page.getByRole('button', { name: 'Create free account' }).click();
  await expect(
    page.getByText(
      'You will see each application here, with its status at every stage and any evidence a recruiter asks you for.',
    ),
  ).toBeVisible();
}
async function chooseInterview(page: Page) {
  for (const box of await page.getByRole('checkbox', { name: INTERVIEW }).all()) await box.check();
}

test('Scenario: Answering without consent links nothing; a guest is not asked', async ({ page, browser }) => {
  const { requestId, token } = await sendToYoussef();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(portalPath(token));
  await expect(guest.getByRole('button', { name: 'Send to the hiring team' })).toBeVisible();
  await expect(guest.getByRole('checkbox', { name: LINK_CONSENT })).toHaveCount(0);
  await guest.context().close();

  await candidateAccount(page, 'Youssef Aziz');
  await page.goto(portalPath(token));
  await expect(page.getByRole('checkbox', { name: LINK_CONSENT })).not.toBeChecked();
  await chooseInterview(page);
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
  await page.goto('/candidates/me');
  await expect(
    page.getByText(
      'You will see each application here, with its status at every stage and any evidence a recruiter asks you for.',
    ),
  ).toBeVisible();
});

// AIV-P1-409: a forwarded link, answered by an account whose email is not on the record.
test('Scenario: Another email is not linked; the code sent to the address on file is asked for', async ({ page }) => {
  await candidateAccount(page, 'Maria Santos');
  const { token } = await sendToYoussef();
  await page.goto(portalPath(token));
  await chooseInterview(page);
  await page.getByRole('checkbox', { name: LINK_CONSENT }).check();
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  await expect(
    page.getByText('This request was sent to a different email. We emailed a code to the address on file.'),
  ).toBeVisible();
  // Keyboard path: the field, then the button.
  await page.getByLabel('Code from the email').fill('000000');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/That code is not right|This code has expired/)).toBeVisible();
  await page.goto('/candidates/me');
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Senior AI Engineer' })).toHaveCount(0);
});

test('Scenario: With consent the job joins My applications, and the next request is answered from there', async ({
  page,
  browser,
}) => {
  const first = await sendToYoussef();
  // AIV-P1-409: his verified email is the one on his record, so the link is made at once.
  await candidateAccount(page, 'Youssef Aziz', 'youssef.aziz@example.com');
  await page.goto(portalPath(first.token));
  await chooseInterview(page);
  await page.getByRole('checkbox', { name: LINK_CONSENT }).check();
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  await page.goto('/candidates/me');
  const row = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Senior AI Engineer' });
  await expect(row).toContainText('Evidence sent');
  await expect(page.getByRole('link', { name: /Add evidence/ })).toHaveCount(0);

  // Scenario: A waiting request is shown first.
  const { requestId, token } = await sendToYoussef();
  await page.reload();
  const card = page.getByRole('region', { name: 'The recruiter asked for two pieces of evidence' });
  await expect(card).toContainText('Arabic and bilingual NLP');
  await expect(card).toContainText('Cost and reliability');

  // Already linked: the emailed link does not ask again.
  await page.goto(portalPath(token));
  await expect(page.getByRole('button', { name: 'Send to the hiring team' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: LINK_CONSENT })).toHaveCount(0);

  // Scenario: Another candidate's request cannot be opened.
  const stranger = await (await browser.newContext()).newPage();
  await candidateAccount(stranger, 'Arjun Mehta');
  expect((await stranger.goto(`/candidates/me/requests/${requestId}`))?.status()).toBe(404);
  await stranger.context().close();

  // Scenario: Answering from the account, by keyboard from the card.
  await page.goto('/candidates/me');
  await page.getByRole('link', { name: 'Add evidence: Senior AI Engineer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/candidates/me/requests/${requestId}$`));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Youssef, show us the work behind two things you told us' }),
  ).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expectAccessible(page);
  await chooseInterview(page);
  await page.getByRole('button', { name: 'Save and finish later' }).click();
  await expect(page.getByText('Saved. Open it again from My applications to finish.')).toBeVisible();
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(page.getByText(DONE)).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
  await page.getByRole('banner').getByRole('link', { name: 'My applications' }).click();
  await expect(row).toContainText('Evidence sent');
  await expect(page.getByRole('link', { name: /Add evidence/ })).toHaveCount(0);
});
