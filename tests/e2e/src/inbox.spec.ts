import { expect, test, type Page } from '@playwright/test';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes, volatile } from './gallery.ts';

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
    .getByRole('region', { name: 'New applications, strongest first pass first' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
const names = (page: Page) =>
  page.getByRole('region', { name: 'New applications, strongest first pass first' }).locator('li .font-semibold');
const openRow = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `Show details for ${name}` }).click();
  return personRow(page, name);
};

test('Scenario: Header and views: opened from the sidebar, with its count', async ({ page }) => {
  await signIn(page, { email: RANIA });
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Inbox 5' });
  await hydrated(link);
  await link.click();
  await expect(page).toHaveURL(/\/app\/inbox$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  // AIV-P1-333: a view with nobody in it ("CV needs a look") is not offered.
  await expect(views(page).getByRole('radio')).toHaveCount(5);
  for (const name of [
    'Worth your time today 5',
    'Needs evidence 3',
    'Applied to several jobs 2',
    'Already submitted 1',
    'Everyone 31',
  ])
    await expect(views(page).getByRole('radio', { name })).toBeVisible();
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Add CVs' })).toHaveAttribute('href', '/app/jobs');
});

test('Scenario: A row shows what the first pass rests on', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  const fatima = await openRow(page, 'Fatima Al Hammadi');
  await expect(fatima).toContainText('LinkedIn');
  await expect(fatima).toContainText('Referral');
  await expect(fatima).toContainText('QA Automation Engineer');
  await expect(fatima.getByRole('img', { name: '3 backed, 0 claim, 0 unknown' })).toBeVisible();
  await expect(fatima).toContainText('First pass only. A full assessment collects evidence');
  // Only the quoted phrase carries the highlighter, with its hidden "cited evidence" word; the rest of the line does not.
  await expect(fatima.locator('mark')).toHaveText('cited evidence 148 of 171 test cases');
  await expect(fatima).toContainText('148 of 171 test cases in checkout-e2e are hers.');
  await expect(fatima.getByRole('link', { name: 'Assess fully' })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/,
  );
  // Several jobs: one row, under the strongest first pass.
  await expect(personRow(page, 'Youssef Aziz')).toHaveCount(1);
  await expect(personRow(page, 'Youssef Aziz')).toContainText('Staff Backend Engineer · 5 jobs · best fit shown');
});

// AIV-P1-022: the flags. The seed's jobs all have approved guides; best fit among them is unit-tested (inbox.test.ts).
test('Scenario: Several jobs, best fit shown, and already submitted: flags with icons and words', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  const tarek = personRow(page, 'Tarek Mansour');
  await expect(tarek).toContainText('Staff Backend Engineer · 2 jobs · best fit shown');
  await expect(tarek.getByText('Applied to 2 jobs').locator('svg')).toHaveAttribute('aria-hidden', 'true');
  const youssef = personRow(page, 'Youssef Aziz');
  await expect(youssef.getByText('Applied to 5 jobs')).toBeVisible();
  const anna = personRow(page, 'Anna Schmidt');
  await expect(anna.getByText('Already submitted, Tue 3 Nov').locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(anna.getByRole('link', { name: 'Check before acting' })).toBeVisible();
  await views(page).locator('label', { hasText: 'Already submitted' }).click();
  await expect(names(page)).toHaveText(['Anna Schmidt']);
});

// AIV-P1-022: Youssef sent one CV (one hash) to all five jobs, and his first pass found nothing but that CV.
test('Scenario: Same CV to five roles', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  const youssef = await openRow(page, 'Youssef Aziz');
  await expect(youssef).toContainText('Staff Backend Engineer · 5 jobs · best fit shown');
  await expect(youssef).toContainText('The same CV sent to all five jobs. Nothing to inspect yet.');
  // Tarek's two applications share a CV too, but his line cites evidence, so it stays as it is.
  await expect(await openRow(page, 'Tarek Mansour')).not.toContainText('The same CV');
});

test('Scenario: Strongest first, nobody rejected: Show more loads the next 25', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox?view=needsEvidence');
  // Kept in the URL; back to Everyone by keyboard: one Tab stop, the arrow keys choose.
  await expect(views(page).getByRole('radio', { name: 'Needs evidence 3' })).toBeChecked();
  await views(page).getByRole('radio', { name: 'Needs evidence 3' }).focus();
  // AIV-P1-333: "CV needs a look" has nobody, so it is not offered: three steps to Everyone.
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(views(page).getByRole('radio', { name: 'Everyone 31' })).toBeChecked();
  await expect(page).toHaveURL(/\/app\/inbox$/);

  await expect(names(page)).toHaveCount(25);
  await expect(names(page).first()).toHaveText(/Fatima Al Hammadi|Tarek Mansour/);
  await expect(names(page).nth(5)).toHaveText('Paolo Garcia');
  await expect(page.getByText('First pass not run yet').first()).toBeVisible();
  await expect(page.getByText('Showing 25 of 31')).toBeVisible();
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(names(page)).toHaveCount(31);
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(page.getByText('Showing 31 of 31')).toBeVisible();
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
  const preview = page.getByRole('region', { name: 'Preview: evidence request to Paolo Garcia' });
  await expect(async () => {
    if ((await preview.count()) === 0)
      await paolo.getByRole('button', { name: 'Request evidence from Paolo Garcia' }).click({ timeout: 1000 });
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(page).toHaveURL(/\/app\/inbox\?view=needsEvidence$/);
  await expectAccessibleInBothThemes(page);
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
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(names(page)).toHaveCount(31);
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Daniel Novak'])
    await expect(personRow(page, name), name).toHaveCount(0);
});

// SAFETY: mutation check: changed the inbox entry's capability to member -> this test failed (the Inbox opened)
test('an interviewer cannot open the Inbox: not found, and no link in the sidebar', async ({ page }) => {
  await signIn(page, { email: 'noor.panel@example.com' });
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /^Inbox/ })).toHaveCount(0);
  await page.goto('/app/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on the Inbox, populated and empty (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(personRow(page, 'Fatima Al Hammadi')).toBeVisible();
    await expectAccessible(page);
    await context.clearCookies({ name: '__Host-credalent-session' });
    await signIn(page, { email: 'nadia@example.com' });
    await page.goto('/app/inbox');
    await expect(page.getByText('Nothing new.')).toBeVisible();
    await expectAccessible(page);
  });
}

for (const theme of themes) {
  test(`the Inbox against the artboard (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(personRow(page, 'Fatima Al Hammadi')).toBeVisible();
    await expect(page).toHaveScreenshot(`inbox-${theme}.png`, { fullPage: true, mask: volatile(page) });
  });
}

// AIV-P1-509: the Expandable rows by keyboard: select all, a row's checkbox, its one action, then its chevron.
test('Scenario: Keyboard path through the Inbox: select all, row checkbox, action, chevron', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox?view=needsEvidence');
  const list = page.getByRole('region', { name: 'New applications, strongest first pass first' });
  const first = list.getByRole('listitem').first();
  await page.getByRole('checkbox', { name: /^Select all \d+ shown$/ }).focus();
  await page.keyboard.press('Tab');
  await expect(first.getByRole('checkbox')).toBeFocused();
  await page.keyboard.press('Tab');
  // The row's one action: a button or a link, never two.
  await expect(first.locator(':focus')).toHaveCount(1);
  await expect(first.locator(':focus')).not.toHaveAttribute('aria-expanded');
  await page.keyboard.press('Tab');
  const toggle = first.getByRole('button', { name: /^Show details for / });
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(first).toContainText('First pass only');
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle.locator('svg')).toBeVisible();
});

// AIV-P1-509 "Assess all N": it only opens the preview of everyone in the open view; Cancel changes nothing.
test('Scenario: Bulk assess is previewed and confirmed: "Assess all N" opens the preview and Cancel moves nobody', async ({
  page,
}) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox?view=needsEvidence');
  const assess = page.getByRole('button', { name: /^Assess all \d+$/ });
  await expect(assess).toBeVisible();
  const count = (await assess.textContent())?.match(/\d+/)?.[0] ?? '';
  await assess.click();
  const preview = page.getByRole('region', { name: new RegExp(`^Assess ${count} (people|person) fully`) });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Nothing changes until you confirm.');
  await expect(preview.getByRole('listitem')).toHaveCount(Number(count));
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
  // Nobody moved: the same people are listed, and no outcome is announced.
  await expect(names(page)).toHaveCount(Number(count));
  await expect(page.getByText(/moved to full assessment/)).toHaveCount(0);
});

// AIV-P1-509 (replaces the Inbox entry of tables-on-phone.spec.ts): the rows are Expandable rows, not a table.
for (const theme of themes)
  test(`Scenario: The Inbox on a 390 px phone: its rows reflow, nothing scrolls sideways, axe clean (${theme})`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(personRow(page, 'Fatima Al Hammadi')).toBeVisible();
    await page.getByRole('button', { name: 'Show details for Fatima Al Hammadi' }).click();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });

// AIV-P1-333 J2 step: "Run first pass on N" for the 24 synthetic applicants the worker has not reached, after a preview.
// Confirming queues their assessment (no worker runs in these specs), so their rows still read "First pass not run yet"
// and the counts above hold. The per-person checks (role, job) and the refusal are proven on PostgreSQL
// (tests/integration/src/evidence-mapping.test.ts).
for (const theme of themes)
  test(`Scenario: Inbox offers the first pass: preview by keyboard, Cancel changes nothing (${theme}, 390 px, axe)`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The one primary action while anyone waits for a first pass; "Add CVs" steps down to secondary.
    const run = page.getByRole('button', { name: 'Run first pass on 24' });
    await expect(run).toBeVisible();
    const preview = page.getByRole('region', { name: 'Run the first pass on 24 people' });
    await expect(async () => {
      await run.focus();
      if ((await preview.count()) === 0) await page.keyboard.press('Enter');
      await expect(preview).toBeVisible({ timeout: 2000 });
    }).toPass();
    await expect(preview).toContainText('Synthetic applicant 01');
    await expectAccessible(page);
    // Cancel by keyboard: nothing runs, and focus returns to the button.
    await preview.getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Enter');
    await expect(preview).toHaveCount(0);
    await expect(run).toBeFocused();
  });

test('Scenario: Inbox offers the first pass: confirm queues it, and the queued leave the button', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app/inbox');
  const preview = page.getByRole('region', { name: 'Run the first pass on 24 people' });
  await expect(async () => {
    if ((await preview.count()) === 0) await page.getByRole('button', { name: 'Run first pass on 24' }).click();
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await preview.getByRole('button', { name: 'Run first pass on 24' }).click();
  await expect(page.getByText('First pass started for 24 people. Their rows update when it is done.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Run first pass on/ })).toHaveCount(0);
  await expect(
    personRow(page, 'Fatima Al Hammadi').getByRole('img', { name: '3 backed, 0 claim, 0 unknown' }),
  ).toBeVisible();
});

// AIV-P1-333: My desk's "Not yet assessed" card counts the same 24 and leads to the Inbox.
test('Scenario: Desk card "Not yet assessed": Run first pass on 24', async ({ page }) => {
  await signIn(page, { email: RANIA });
  await page.goto('/app');
  const card = page
    .getByRole('region', { name: 'What needs you today' })
    .getByRole('listitem')
    .filter({ hasText: 'Not yet assessed' });
  await expect(card).toHaveText(/^Not yet assessed24 people in the Inbox with no first pass\..*Run first pass on 24/);
  await card.getByRole('link', { name: 'Run first pass on 24' }).click();
  await expect(page).toHaveURL(/\/app\/inbox$/);
});

// AIV-P1-023 J2 step: act on selections, after a preview. Last in the file: it moves synthetic applicants 22 to 24 out
// of Inbox Co, and every count above assumes they are still there. Fatima and Tarek's own move, the audit, the 403 and
// the partial failure are proven on PostgreSQL (tests/integration/src/choose-for-interview.test.ts).
// No retry: the first attempt moves its applicants, so a retry could only fail on their absence and hide the real error.
test.describe('Inbox bulk actions', () => {
  test.describe.configure({ retries: 0 });

  test('Scenario: select, preview, Cancel changes nothing, then Assess fully and Add to talent pool', async ({
    page,
  }) => {
    await signIn(page, { email: RANIA });
    await page.goto('/app/inbox');
    const bar = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bar).toHaveCount(0);
    const preview = (title: RegExp) => page.locator('section', { has: page.getByRole('heading', { name: title }) });

    // Cancel changes nothing, and the selection stays.
    await page.getByRole('checkbox', { name: 'Select Fatima Al Hammadi' }).check();
    await bar.getByRole('button', { name: 'Assess fully' }).click();
    await expect(bar.getByRole('button', { name: /reject|decline/i })).toHaveCount(0);
    await expectAccessible(page);
    await preview(/^Assess 1 person fully/)
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(page.getByRole('checkbox', { name: 'Select Fatima Al Hammadi' })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Select Fatima Al Hammadi' }).uncheck();
    await expect(bar).toHaveCount(0);

    // Assess fully: both leave the Inbox once confirmed.
    for (const name of ['Synthetic applicant 24', 'Synthetic applicant 23'])
      await page.getByRole('checkbox', { name: `Select ${name}` }).check();
    await bar.getByRole('button', { name: 'Assess fully' }).click();
    const assess = preview(/^Assess 2 people fully for their best-fit job\. Nothing is sent to them\.$/);
    await expect(assess).toContainText('Synthetic applicant 24');
    await assess.getByRole('button', { name: 'Assess fully' }).click();
    await expect(page.getByText('2 people moved to full assessment.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 24')).toHaveCount(0);
    await expect(personRow(page, 'Synthetic applicant 23')).toHaveCount(0);
    await expect(bar).toHaveCount(0);

    // Add to talent pool: he leaves the Inbox, and nothing is sent.
    await page.getByRole('checkbox', { name: 'Select Synthetic applicant 22' }).check();
    await bar.getByRole('button', { name: 'Add to talent pool' }).click();
    const pool = preview(/^1 person leaves the Inbox and joins the talent pool/);
    await expect(pool).toContainText('They are not contacted.');
    await pool.getByRole('button', { name: 'Add to talent pool' }).click();
    await expect(page.getByText('1 person moved to the talent pool.')).toBeVisible();
    await expect(personRow(page, 'Synthetic applicant 22')).toHaveCount(0);
  });
});
