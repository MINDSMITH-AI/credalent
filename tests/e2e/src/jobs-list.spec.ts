import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-006: AP's workspace "Demo" has the five demo jobs (seed.ts). Not Alex's
// "Demo Hiring Co", where the add-job spec adds jobs.
const AP = 'ap@example.com';

// AIV-P1-507: each job is a card (an article); its title is the card's link.
const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title, exact: true }) });

test('Scenario: The seeded workspace draws a card per active job', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Four approved jobs are Active and the draft scoring guide is under Drafts (seed.ts).
  for (const name of ['Active 4', 'Drafts 1', 'Closed 0'])
    await expect(page.getByRole('radio', { name })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  const sae = card(page, 'Senior AI Engineer');
  await expect(sae).toContainText('Engineering · DIFC, Dubai');
  // The evidence percentage counts backed people only and states its basis; none assessed is "Not yet available".
  await expect(sae.getByText('backed by evidence')).toBeVisible();
  await expect(sae.getByText('Observed', { exact: true })).toBeVisible();
  await expect(
    sae.getByRole('img', { name: /^\d+% of the \d+ assessed people? (has|have) a competency backed by evidence/ }),
  ).toBeVisible();
  // AIV-P1-525: the definition links are gone.
  await expect(page.getByRole('button', { name: /^What is/ })).toHaveCount(0);
  await expectAccessible(page);
});

// AIV-P1-527: the header line counts jobs. The seed's AP desk holds 4 things on 2 of the 5 jobs: the draft's scoring
// guide to approve is one of them, so 2 jobs need action though one card says "Needs your action".
test('Scenario: The jobs list says how much needs me, in jobs, in light and dark', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.getByText('All 5', { exact: true })).toBeVisible();
    await expect(page.getByText('Needs your action 2', { exact: true })).toBeVisible();
    await expect(page.getByText('4 things to do across 2 jobs', { exact: true })).toBeVisible();
    await expectAccessible(page);
  }
});

// AIV-P1-489 "Next actions are links on the jobs list": each card's next step goes where the desk's does.
test("Scenario: A job card's next action is a link", async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  const next = page
    .getByRole('article')
    .getByRole('link', { name: /^(Send shortlist|Review top|Request evidence|Open candidates|Invite)/ });
  await expect(next.first()).toBeVisible();
  for (const link of await next.all()) await expect(link).toHaveAttribute('href', /^\/app\/jobs\/[0-9a-f-]{36}\//);
  await expectAccessible(page);
});

test('Scenario: A job without an approved scoring guide is a draft, and is not assessed', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs?filter=drafts');
  const draft = card(page, 'Senior Product Designer');
  await expect(draft).toContainText('Design · Abu Dhabi');
  await expect(draft.getByText('Scoring guide not approved')).toBeVisible();
  // No ring before approval: nothing is assessed, and it says so (AGENTS.md 1.7).
  await expect(draft.getByRole('img')).toHaveCount(0);
  await expect(draft.getByText('Not yet available').first()).toBeAttached();
});

// mutation check: made the drafts filter match every row -> this test failed (the tab read "Drafts 5")
test('Scenario: Filter to drafts, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'Active 4' })).toBeChecked();
  await hydrated(page.getByRole('radio', { name: 'Active 4' }));
  await page.getByRole('radio', { name: 'Active 4' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Drafts 1' })).toBeChecked();
  await expect(page).toHaveURL(/\?filter=drafts$/);
  const titles = page.getByRole('article').getByRole('heading');
  await expect(titles).toHaveText(['Senior Product Designer']);
  await page.reload();
  await expect(titles).toHaveText(['Senior Product Designer']);
});

// AIV-P1-283 "A hiring owner sees only granted jobs": Head of Engineering is granted Senior AI Engineer, and their row
// reads the same stage as AP's.
test('Scenario: A hiring owner sees only granted jobs, with the same stage and counts', async ({ page, context }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Read once the row is drawn: read straight after the navigation it came back empty (run 48262049437).
  await expect(card(page, 'Senior AI Engineer')).toHaveCount(1);
  // The stage line; the hiring owner's next action is read, not a button.
  const cells = (p: Page) => card(p, 'Senior AI Engineer').locator('dl > dd').first().textContent();
  const adminSees = await cells(page);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto('/app/jobs');
  await expect(card(page, 'Senior AI Engineer')).toHaveCount(1);
  expect(await cells(page)).toEqual(adminSees);
  // Head of Engineering is granted the jobs they own (seed.ts), never Senior Product Manager, Payments.
  await expect(card(page, 'Senior Product Manager, Payments')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^Active \d+$/ })).not.toHaveAccessibleName('Active 4');
});
