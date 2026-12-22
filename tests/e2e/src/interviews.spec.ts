import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { chooseFromMenu, expectAccessible, interviewMore } from './gallery.ts';
import { tabWith } from './interviewTabs.ts';
import { expectRefused } from './refused.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P2-002, journey J3: the Interviews list. AP's workspace "Demo" has four ongoing interviews and one completed on
// its Senior AI Engineer job, on days counted from the seed's run (seed.ts), so the day-relative labels come from
// seededInterviewLabels: a run across Gulf midnight reads the next day's (AIV-P1-149). Nadia's workspace has none.
const AP = 'ap@example.com';
const EMPTY = 'No interviews yet.';

const row = (page: Page, candidate: string) => page.getByRole('row').filter({ hasText: candidate });

test('Scenario: Ongoing interviews', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/interviews?show=list');
  await expect(page.getByRole('heading', { level: 1, name: 'Interviews' })).toBeVisible();
  // In #content: while the page streams in, loading.tsx's copy of the header is still in the document, hidden.
  await expect(page.locator('#content').getByText(/^This week: /)).toBeVisible();
  // Four ongoing across Today, Upcoming and Scorecards due (which tab depends on the day), one completed.
  await expect(page.getByRole('radio', { name: 'Scorecards due 1' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Completed 1' })).toBeVisible();
  for (const name of ['Daniel Novak', 'Priya Nair', 'Arjun Menon', 'Huda Al Mansoori'])
    await expect(await tabWith(page, name)).toBeVisible();
  // The status words sit in the Status column beside the chip (AIV-P1-694).
  await expect((await tabWith(page, 'Huda Al Mansoori')).getByRole('cell').nth(5)).toHaveText(
    /^Scorecard dueOverdue by \d+ days?$/,
  );
  await expect(
    (await tabWith(page, 'Arjun Menon')).getByRole('button', { name: 'Start interview with Arjun Menon' }),
  ).toBeVisible();
  // SAFETY: mutation check: restored guideReadyFor "Open the interview guide for {name}" -> this test failed with
  // label-content-name-mismatch
  await expectAccessible(page);
  // AIV-P1-220: the link's name starts with the words it shows (WCAG 2.5.3), and it opens his scorecard with the guide.
  // It is in the row's "More actions" menu (AIV-P1-694).
  await chooseFromMenu(
    page,
    interviewMore(await tabWith(page, 'Arjun Menon'), 'Arjun Menon'),
    'Guide ready: open the interview guide for Arjun Menon',
  );
  await expect(page).toHaveURL(/\/app\/interviews\/[0-9a-f-]{36}(\?from=[\w-]+)?$/);
  await expect(page.getByRole('main')).toContainText('Arjun Menon');
  await expect(page.getByText('No open gaps. Use the structured questions for this round.')).toBeVisible();
});

// AIV-P1-489 "Scorecards due match everywhere": the sidebar, the page's summary and "Waiting on you", and the desk, which
// shows the viewer's own (here they are all theirs).
test('Scenario: Scorecards due match on the sidebar and Interviews, and the desk shows the viewer’s own', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/interviews');
  const nav = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /^Interviews/ });
  const due = Number(/(\d+) scorecards? due/.exec((await nav.textContent()) ?? '')?.[1]);
  expect(due).toBeGreaterThan(0);
  await expect(page.locator('#content').getByText(new RegExp(`${due} scorecards? to fill in`))).toBeVisible();
  const waiting = page.getByRole('region', { name: 'Waiting on you', exact: true });
  await expect(waiting.getByRole('region', { name: 'Scorecards due' }).getByRole('listitem')).toHaveCount(due);
  await page.goto('/app');
  await expect(page.getByRole('link', { name: /^Complete the scorecard/ })).toHaveCount(due);
  await expectAccessibleInBothThemes(page);
});

test('Scenario: Completed tab and summary, by keyboard', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/interviews?show=list');
  await tabWith(page, 'Huda Al Mansoori');
  await page.getByRole('radio', { name: /^Scorecards due/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Completed 1' })).toBeChecked();
  const table = page.getByRole('table', { name: 'Interviews' });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  const cells = row(page, 'Sara Al Qahtani').getByRole('cell');
  await expect(cells.nth(5)).toHaveText('Completed');
  // AIV-P2-096: AP plans interviews, and the job's plan has a Round 2.
  await expect(cells.nth(7).getByRole('button', { name: 'Plan Round 2 for Sara Al Qahtani' })).toBeVisible();
  // The count states its basis (AGENTS.md 1.7).
  await expect(page.getByText('1 interview completed with 1 person across 1 job so far.')).toContainText('Observed');
});

test('Scenario: Empty state', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/interviews?show=list');
  await expect(page.getByText(EMPTY)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'All 0' })).toBeChecked();
  await expect(page.getByText(/so far\.$/)).toHaveCount(0);
  // No ongoing interview: the sidebar shows no count.
  await expect(
    page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Interviews', exact: true }),
  ).toBeVisible();
});

// Daniel's interview is real, in AP's workspace: Nadia, in her own, gets the same 404 as for an id that never existed
// (the contract's `getScorecard` returns null for it, tested on PostgreSQL in tests/integration/src/interviews.test.ts).
test("Scenario: Another workspace's interviews are not reachable", async ({ page, context }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/interviews?show=list');
  const theirs = await row(page, 'Daniel Novak').getByRole('link', { name: 'Open scorecard' }).getAttribute('href');
  expect(theirs).toMatch(/^\/app\/interviews\/[0-9a-f-]{36}(\?from=[\w-]+)?$/);
  expect((await page.goto(theirs ?? ''))?.status()).toBe(200);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'nadia@example.com' });
  for (const path of [theirs ?? '', '/app/interviews/0190d4a2-0000-7000-8000-00000000beef', '/app/interviews/daniel']) {
    expect((await page.goto(path))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Interview not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Interviews' })).toBeVisible();
  }
});

// AIV-P1-302: a workspace of Ayesha's own, so no other spec sees her demoted or Arjun's seeded interview started.
// SAFETY: mutation check: removed the job visibility and interview.conduct checks in the module's startInterview -> this
// test failed (status in_progress); without interview.conduct alone it passes, as row-level security hides the job first
// SAFETY: mutation check: removed the interview_not_found redirect in the action -> this test failed (no 403 page)
test('Scenario: A refused "Start interview" shows the No access page; allowed, it opens the scorecard', async ({
  page,
}) => {
  const email = `ayesha+start-${Date.now()}@example.com`;
  const { interviewId } = await jobWithInterview(await approvedWorkspace(email, 'Start interviews'), {
    title: 'Senior AI Engineer',
    candidate: 'Arjun Menon',
  });
  // Not booked yet, so Schedule is the row's main action and "Start interview" is in its "More actions" menu (AIV-P1-694).
  const start = () => chooseFromMenu(page, interviewMore(page, 'Arjun Menon'), 'Start interview with Arjun Menon');
  await signIn(page, { email });
  await page.goto('/app/interviews?show=list');
  await expect(interviewMore(page, 'Arjun Menon')).toBeVisible();
  await expectRefused(
    page,
    email,
    sql`select status, (select count(*) from interviews.scorecard_drafts where interview_id = ${interviewId}) as drafts
      from interviews.interview where id = ${interviewId}`,
    start,
  );
  await page.goto('/app/interviews?show=list');
  await start();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Arjun Menon' })).toBeVisible();
  await page.goto('/app/interviews?show=list');
  await expect(row(page, 'Arjun Menon').getByRole('cell').nth(5)).toHaveText('In progress');
});
