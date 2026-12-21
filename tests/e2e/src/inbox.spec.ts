import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-021 J2 step: the Inbox. Rania's workspace "Inbox Co" (seed.ts) has the Inbox artboard's applicants on five
// jobs with their first passes, and 24 synthetic applicants the worker has not reached: 31 people from 38 arrivals and
// 5 sources, Tarek Mansour and Youssef Aziz (the same CV to all five jobs) in more than one job. No other spec adds to
// it. The artboard's figures (212, 181) are the demo's; the fold's rules are unit-tested in
// features/inbox/domain/inbox.test.ts.
const RANIA = 'rania.inbox@example.com';

const views = (page: Page) => page.getByRole('radiogroup', { name: 'Views' });
// AIV-P1-509: one Expandable row per person in the list card; its details open from "Show details for <name>".
const personRow = (page: Page, name: string) =>
  page
    .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
const names = (page: Page) =>
  page
    .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
    .locator('li .min-w-0.flex-1 > .font-bold');
/**
 * Everyone's page `n` (from page 1). AIV-P2-164: the 24 not assessed yet come first, so the seven first passes are on
 * page 3 (Tarek, Fatima, Mark, Anna, Sneha, Paolo) and page 4 (Youssef).
 */
const toPage = async (page: Page, n: number) => {
  const next = page.getByRole('button', { name: 'Next' });
  await hydrated(next);
  for (let i = 1; i < n; i++) {
    await next.click();
    await expect(page.getByText(`${i * 10 + 1}–${Math.min((i + 1) * 10, 31)} of 31`)).toBeVisible();
  }
};
const openRow = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `Show details for ${name}` }).click();
  return personRow(page, name);
};

test('Scenario: Header and views: opened from the sidebar, with its count', async ({ page }) => {
  await signIn(page, { email: RANIA });
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Inbox 31' });
  await hydrated(link);
  await link.click();
  await expect(page).toHaveURL(/\/app\/inbox$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  // AIV-P1-333: a view with nobody in it ("CV needs a look") is not offered.
  await expect(views(page).getByRole('radio')).toHaveCount(5);
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeChecked();
});

// AIV-P1-489 "New applications match": the sidebar badge is the Inbox's "Everyone N" (people with a new application). My
// desk's "N new applications across your jobs" is the same set, proven in loadDesk.test.ts (the desk shows "Not yet
// assessed" for the part with no first pass here, whose 24 is asserted below).
test("Scenario: The sidebar Inbox badge is the Inbox's Everyone count", async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Inbox 31' })).toBeVisible();
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeChecked();
});

test('Scenario: A row shows what the first pass rests on', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await toPage(page, 3);
  const fatima = await openRow(page, 'Fatima Al Hammadi');
  await expect(fatima).toContainText('LinkedIn');
  await expect(fatima).toContainText('Referral');
  await expect(fatima).toContainText('QA Automation Engineer');
  await expect(fatima.getByRole('img', { name: '3 backed, 0 claim, 0 unknown' })).toBeVisible();
  // The line carries no source label, so it is plain text, never a highlight with an invented source (AIV-P1-520).
  await expect(fatima.locator('mark')).toHaveCount(0);
  await expect(fatima).toContainText('148 of 171 test cases in checkout-e2e are hers.');
  await expect(fatima.getByRole('link', { name: 'Assess fully' })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/,
  );
  // Several jobs: one row, under the strongest first pass.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(personRow(page, 'Youssef Aziz')).toHaveCount(1);
  await expect(personRow(page, 'Youssef Aziz')).toContainText('Staff Backend Engineer · 5 jobs · best fit shown');
});

// AIV-P1-022: the flags. The seed's jobs all have approved guides; best fit among them is unit-tested (inbox.test.ts).
test('Scenario: Several jobs, best fit shown, and already submitted: flags with icons and words', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await toPage(page, 3);
  const tarek = personRow(page, 'Tarek Mansour');
  await expect(tarek).toContainText('Staff Backend Engineer · 2 jobs · best fit shown');
  await expect(tarek.getByText('Applied to 2 jobs')).toBeVisible();
  const anna = personRow(page, 'Anna Schmidt');
  await expect(anna.getByText('Already submitted, Tue 3 Nov')).toBeVisible();
  await expect(anna.getByRole('link', { name: 'Check before acting' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  const youssef = personRow(page, 'Youssef Aziz');
  await expect(youssef.getByText('Applied to 5 jobs')).toBeVisible();
  await views(page).locator('label', { hasText: 'Already submitted' }).click();
  await expect(names(page)).toHaveText(['Anna Schmidt']);
});

// AIV-P1-527: one "in N jobs" figure: the Inbox's and the profile's "Across your jobs" agree.
test('Scenario: A person in several jobs is the same number on the Inbox and on their profile', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await toPage(page, 4);
  const youssef = await openRow(page, 'Youssef Aziz');
  await expect(youssef.getByText('Applied to 5 jobs')).toBeVisible();
  // His row asks for evidence, so the profile is opened from the job's ranking, which names everyone who applied.
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Staff Backend Engineer', exact: true }).first().click();
  await page.getByRole('link', { name: 'Youssef Aziz' }).first().click();
  await expect(page.getByText('Applied to 5 of 5 jobs.')).toBeVisible();
});

// AIV-P1-022: Youssef sent one CV (one hash) to all five jobs, and his first pass found nothing but that CV.
test('Scenario: Same CV to five roles', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await toPage(page, 3);
  // Tarek's two applications share a CV too, but his line cites evidence, so it stays as it is.
  await expect(await openRow(page, 'Tarek Mansour')).not.toContainText('The same CV');
  await page.getByRole('button', { name: 'Next' }).click();
  const youssef = await openRow(page, 'Youssef Aziz');
  await expect(youssef).toContainText('Staff Backend Engineer · 5 jobs · best fit shown');
  await expect(youssef).toContainText('The same CV sent to all five jobs. Nothing to inspect yet.');
});

// AIV-P2-164 (B4): the Inbox is a to-do list, so the people not assessed yet lead, then the first passes, strongest
// first; nobody is hidden (AGENTS.md 1.5). The order itself is unit-tested in inbox.test.ts.
test('Scenario: Not assessed yet first, then the strongest first pass, nobody rejected: ten a page (axe, light and dark)', async ({
  page,
}) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox?view=needsEvidence');
  // Kept in the URL; back to Everyone by keyboard: one Tab stop, the arrow keys choose.
  await expect(views(page).getByRole('radio', { name: 'Needs evidence 3' })).toBeChecked();
  await views(page).getByRole('radio', { name: 'Needs evidence 3' }).focus();
  // AIV-P1-333: "CV needs a look" has nobody, so it is not offered: three steps to Everyone.
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeChecked();
  await expect(page).toHaveURL(/\/app\/inbox$/);

  await expect(names(page)).toHaveCount(10);
  // The caption states the order's basis.
  await expect(
    page.getByText(/One person per row: not assessed yet first, then the strongest first pass\./),
  ).toBeVisible();
  // The newest arrival not assessed yet is on page 1, above every first pass (AIV-P2-159 orders by mentions, then newest).
  await expect(names(page).first()).toHaveText('Synthetic applicant 05');
  await expect(names(page).nth(1)).toHaveText('Synthetic applicant 24');
  await expect(page.getByText('1–10 of 31')).toBeVisible();
  await expectAccessible(page);
  await toPage(page, 3);
  await expect(names(page).nth(4)).toHaveText(/Fatima Al Hammadi|Tarek Mansour/);
  await expect(names(page).nth(9)).toHaveText('Paolo Garcia');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(names(page)).toHaveText(['Youssef Aziz']);
  await expect(page.getByText('31–31 of 31')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
});

// AIV-P2-159: no first pass yet, so the row says which must-haves the CV mentions, with no score and no next step. It
// sorts above the other unassessed people, who all come before the seven assessed ones (AIV-P2-164).
test('Scenario: Mentions are shown with no score', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  await expect(names(page).first()).toHaveText('Synthetic applicant 05');
  const row = personRow(page, 'Synthetic applicant 05');
  await expect(row).toContainText('1 of 3 must-haves mentioned in CV');
  await expect(row.getByRole('img')).toHaveCount(0);
  await expect(row.getByRole('link')).toHaveCount(0);
  const toggle = page.getByRole('button', { name: 'Show details for Synthetic applicant 05' });
  await hydrated(toggle);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(row).toContainText('Testing · Mentioned in CV');
  await expect(row).toContainText('Delivery · Not mentioned in CV');
  await expect(row).toContainText('Communication · Cannot tell from the CV');
  await expect(row).not.toContainText('backed');
  await expectAccessible(page);
});

test('Scenario: Needs evidence: Paolo Garcia, 0 of 3, "Request evidence"', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  // The radio itself is visually hidden inside its tab: a pointer clicks the tab.
  await views(page).locator('label', { hasText: 'Needs evidence' }).click();
  await expect(views(page).getByRole('radio', { name: 'Needs evidence 3' })).toBeChecked();
  await expect(page).toHaveURL(/\/app\/inbox\?view=needsEvidence$/);
  await expect(names(page)).toHaveText(['Mark Reyes', 'Paolo Garcia', 'Youssef Aziz']);
  const paolo = await openRow(page, 'Paolo Garcia');
  await expect(paolo.getByRole('img', { name: '0 backed, 3 claim, 0 unknown' })).toBeVisible();
  await expect(paolo).toContainText('CV only. Every must-have rests on a claim.');
  // AIV-P1-466: the row's "Request evidence" opens the request preview here, without leaving the Inbox; Cancel sends nothing.
  const preview = page.getByRole('dialog', { name: 'Preview: evidence request to Paolo Garcia' });
  await expect(async () => {
    if ((await preview.count()) === 0)
      await paolo.getByRole('button', { name: 'Request evidence from Paolo Garcia' }).click({ timeout: 1000 });
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(page).toHaveURL(/\/app\/inbox\?view=needsEvidence$/);
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
});

test('Scenario: Empty inbox', async ({ page }) => {
  // Nadia's workspace has no jobs (seed.ts).
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/inbox');
  await expect(page.getByText('Nothing new.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
});

// Isolation is also proven on PostgreSQL (tests/integration intake.test.ts, assessment-worker.test.ts).
test("Scenario: Another workspace's applicants never show", async ({ page }) => {
  // AP's workspace "Demo" has new applications of its own (the Senior AI Engineer cast, seed.ts), none of Inbox Co's.
  await signIn(page, { email: 'ap@example.com' });
  await page.goto('/app/inbox');
  await expect(views(page)).toBeVisible();
  await expect(personRow(page, 'Fatima Al Hammadi')).toHaveCount(0);
  await page.context().clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  // Everyone counts Inbox Co's 31 alone, and none of Demo's people is listed.
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeVisible();
  // Every page of them, so none of Demo's people hides on a later one.
  for (let i = 0; i < 4; i++) {
    await expect(page.getByText(`Page ${i + 1} of 4`)).toBeVisible();
    for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Daniel Novak'])
      await expect(personRow(page, name), name).toHaveCount(0);
    if (i < 3) await page.getByRole('button', { name: 'Next' }).click();
  }
});

// SAFETY: mutation check: changed the inbox entry's capability to member -> this test failed (the Inbox opened)
test('an interviewer cannot open the Inbox: not found, and no link in the sidebar', async ({ page }) => {
  await signIn(page, { email: 'noor.panel@example.com' });
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /^Inbox/ })).toHaveCount(0);
  await page.goto('/app/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
});

// AIV-P2-161 J2 step: a row not assessed yet opens the preview for that person, by keyboard; Cancel changes nothing.
// Confirm is covered by the bulk scenario below, which uses the same preview.
test('Scenario: "Assess fully" on a row: preview by keyboard, Cancel changes nothing', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  const run = page.getByRole('button', { name: 'Assess fully: Synthetic applicant 05' });
  const preview = page.getByRole('dialog', { name: /^Assess 1 person fully for their best-fit job/ });
  await expect(async () => {
    await run.focus();
    if ((await preview.count()) === 0) await page.keyboard.press('Enter');
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(preview).toContainText('Synthetic applicant 05');
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(preview).toHaveCount(0);
  await expect(run).toBeVisible();
});

// AIV-P1-333: My desk's "Not yet assessed" card counts the 24 not assessed and leads to the Inbox.
test('Scenario: Desk card "Not yet assessed" leads to the Inbox', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app');
  const card = page
    .getByRole('region', { name: 'What needs you today' })
    .getByRole('listitem')
    .filter({ hasText: 'Not yet assessed' });
  await expect(card).toHaveText(/^Not yet assessed24 people in the Inbox not assessed yet\..*Assess fully/);
  await card.getByRole('link', { name: 'Assess fully' }).click();
  await expect(page).toHaveURL(/\/app\/inbox$/);
});

// AIV-P1-023 J2 step: act on selections, after a preview. Last in the file: it moves synthetic applicants 22 to 24 out
// of Inbox Co, and every count above assumes they are still there. Fatima and Tarek's own move, the audit, the 403 and
// the partial failure are proven on PostgreSQL (tests/integration/src/choose-for-interview.test.ts).
// No retry: the first attempt moves its applicants, so a retry could only fail on their absence and hide the real error.
test.describe('Inbox bulk actions', () => {
  test.describe.configure({ retries: 0 });

  test('Scenario: select, preview, Cancel changes nothing, then Assess fully and Save for later', async ({ page }) => {
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bar).toHaveCount(0);
    const preview = (title: RegExp) => page.getByRole('dialog', { name: title });

    // Cancel changes nothing, and the selection stays.
    await page.getByRole('checkbox', { name: 'Select Synthetic applicant 21' }).check();
    await bar.getByRole('button', { name: 'Assess fully' }).click();
    await expect(bar.getByRole('button', { name: /reject|decline/i })).toHaveCount(0);
    await preview(/^Assess 1 person fully/)
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(page.getByRole('checkbox', { name: 'Select Synthetic applicant 21' })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Select Synthetic applicant 21' }).uncheck();
    await expect(bar).toHaveCount(0);

    // Assess fully: both leave the Inbox once confirmed.
    for (const name of ['Synthetic applicant 24', 'Synthetic applicant 23'])
      await page.getByRole('checkbox', { name: `Select ${name}` }).check();
    await bar.getByRole('button', { name: 'Assess fully' }).click();
    const assess = preview(
      /^Assess 2 people fully for their best-fit job\. Their repositories and links are read and their evidence is scored\. Nothing is sent to them\.$/,
    );
    await expect(assess).toContainText('Synthetic applicant 24');
    await assess.getByRole('button', { name: 'Assess fully' }).click();
    await expect(page.getByText('2 people moved to full assessment.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 24')).toHaveCount(0);
    await expect(personRow(page, 'Synthetic applicant 23')).toHaveCount(0);
    await expect(bar).toHaveCount(0);

    // Save for later: he leaves the Inbox, and nothing is sent.
    await page.getByRole('checkbox', { name: 'Select Synthetic applicant 22' }).check();
    await bar.getByRole('button', { name: 'Save for later' }).click();
    const pool = preview(/^1 person leaves the Inbox and is saved for later/);
    await expect(pool).toContainText('They are not contacted.');
    await pool.getByRole('button', { name: 'Save for later' }).click();
    await expect(page.getByText('1 person saved for later.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 22')).toHaveCount(0);
  });
});
