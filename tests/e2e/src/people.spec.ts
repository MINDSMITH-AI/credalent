import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expectAccessible, hydrated, themes, volatile } from './gallery.ts';

// AIV-P1-048: Candidates (all jobs). AP's workspace "Demo" has the seeded Senior AI Engineer ranking (seed.ts); Nadia's
// workspace has no jobs. Other specs add packs and interview choices in AP's workspace, so the next step and stage are
// not asserted here (the fold's order is unit-tested in features/people/domain/people.test.ts).
const AP = 'ap@example.com';

const personRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

test('Scenario: All jobs: opened from the sidebar, Sara appears once with her evidence score', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Candidates' }).click();
  await expect(page).toHaveURL(/\/app\/candidates$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Candidates' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^All \d+$/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Awaiting evidence \d+$/ })).toBeVisible();
  await expect(page.getByText('Hired · not yet available')).toBeVisible();

  const sara = personRow(page, 'Sara Al Qahtani');
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText('Senior AI Engineer');
  const score = await seededScore('Sara Al Qahtani');
  await expect(sara).toContainText(String(score.backed));
  await expect(sara).toContainText(`up to ${score.upTo} if claims hold`);
  await expect(sara.getByRole('link', { name: 'Sara Al Qahtani', exact: true })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/,
  );
});

// AIV-P1-332 "Same step in the ranking": one rule names each person's next step on both pages. Other specs move AP's
// people on, so the step is read from one page and looked for on the other, not written here.
test('Scenario: Each next step is a real action, the same one the job’s ranking shows', async ({ page }) => {
  await signIn(page, { email: AP });
  const steps: string[] = [];
  await page.goto('/app/candidates');
  for (const name of ['Sara Al Qahtani', 'Arjun Menon']) {
    const step = personRow(page, name).locator(`[aria-label$=", ${name}"]`);
    await expect(step).toHaveCount(1);
    steps.push((await step.getAttribute('aria-label')) ?? '');
  }
  await expect(page.getByRole('table').getByText('Not yet available')).toHaveCount(0);
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const ranking = page.getByRole('table', { name: 'Ranked candidates' });
  for (const step of steps) await expect(ranking.locator(`[aria-label="${step}"]`)).toHaveCount(1);
});

// The fold's own mutation check is in people.test.ts; this proves it on the seeded database.
test('Scenario: Pool and Inbox are not mixed in: nobody not yet assessed is listed', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates');
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
  // Youssef Aziz applied to Senior AI Engineer and is not assessed (seed.ts): the Inbox's, not this page's.
  await expect(page.getByRole('link', { name: 'Youssef Aziz' })).toHaveCount(0);
  await expect(page.getByText('Not yet scored')).toHaveCount(0);
});

test('Scenario: One job, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates');
  const job = page.getByLabel('Job', { exact: true });
  await hydrated(job);
  await job.selectOption((await job.locator('option', { hasText: 'Senior AI Engineer' }).getAttribute('value')) ?? '');
  await expect(page).toHaveURL(/\/app\/candidates\?job=[0-9a-f-]+$/);
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
  await page.reload();
  await expect(job.locator('option:checked')).toHaveText(/^Senior AI Engineer \(\d+\)$/);
});

// Workspace isolation is the contracts' repository filter and row-level security (ADR-005), each tested there.
test('Scenario: No live jobs: a workspace sees only its own people', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/candidates');
  await expect(page.getByText('No one in a live process yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a job' }).last()).toHaveAttribute('href', '/app/jobs/new');
  await expect(page.getByRole('link', { name: 'Sara Al Qahtani' })).toHaveCount(0);
});

// SAFETY: mutation check: removed requireScreen('candidates') from the page -> this test failed (no not-found page)
test('an interviewer cannot open Candidates: not found, and no link in the sidebar', async ({ page }) => {
  await signIn(page, { email: 'noor.panel@example.com' });
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Candidates' })).toHaveCount(
    0,
  );
  // The page streams behind loading.tsx, so the refusal is the not-found page, not a 404 status; requireScreen refuses
  // before anything is read.
  const response = await page.goto('/app/candidates');
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  expect(await response?.text()).not.toContain('Sara Al Qahtani');
});

// AIV-P2-139: "All people". The seeded workspace has fewer than 50 people, so the next page is covered by the
// integration test (no repeats, no gaps) and the component test, not here.
test('Scenario: All people, by keyboard: everyone once, where they are, no score, kept on reload', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates');
  await expect(page.getByRole('radio', { name: 'In a live process' })).toBeChecked();
  const live = page.getByRole('radio', { name: 'In a live process' });
  await hydrated(live);
  await live.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'All people' })).toBeChecked();
  await expect(page).toHaveURL(/\/app\/candidates\?view=all$/);

  const sara = personRow(page, 'Sara Al Qahtani');
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText('Senior AI Engineer ·');
  // Youssef is not assessed, so only this view lists him; no row shows a score.
  await expect(personRow(page, 'Youssef Aziz')).toHaveCount(1);
  await expect(personRow(page, 'Youssef Aziz')).toContainText('In the Inbox');
  await expect(page.getByText(/backed by evidence|up to \d+ if claims hold/)).toHaveCount(0);
  await expect(page.getByText(/^\d+ people?$/)).toBeVisible();
  await expect(page.getByText('Observed', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('radio', { name: 'All people' })).toBeChecked();
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
});

test('Scenario: Search: finds by name, and the text is in no URL or browser storage', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates?view=all');
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
  const search = page.getByLabel('Search by name or email');
  await hydrated(search);
  await search.fill('youssef');
  await expect(personRow(page, 'Youssef Aziz')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Sara Al Qahtani' })).toHaveCount(0);
  expect(page.url()).not.toContain('youssef');
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored.toLowerCase()).not.toContain('youssef');
  await search.fill('zzzz no one');
  await expect(page.getByText('No one matches that search.')).toBeVisible();
});

test('Scenario: A profile opens from All people', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates?view=all');
  await personRow(page, 'Sara Al Qahtani').getByRole('link', { name: 'Sara Al Qahtani', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/);
});

test('Scenario: An empty workspace says so in All people', async ({ page }) => {
  await signIn(page, { email: 'nadia@example.com' });
  await page.goto('/app/candidates?view=all');
  await expect(page.getByText('Nobody here yet. Add CVs to a job to start.')).toBeVisible();
});

for (const theme of themes) {
  test(`axe passes on Candidates, populated and empty (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: AP });
    await page.goto('/app/candidates');
    await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await signIn(page, { email: 'nadia@example.com' });
    await page.goto('/app/candidates');
    await expect(page.getByText('No one in a live process yet')).toBeVisible();
    await expectAccessible(page);
    await signIn(page, { email: AP });
    await page.goto('/app/candidates?view=all');
    await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
    await expectAccessible(page);
  });
}

for (const theme of themes) {
  test(`Candidates against the artboard (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: AP });
    await page.goto('/app/candidates');
    await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Other specs add people and move their steps in "Demo": the rows and the view counts are masked, the layout stays.
    await expect(page).toHaveScreenshot(`candidates-${theme}.png`, {
      fullPage: true,
      mask: [...volatile(page), page.getByRole('table'), page.getByRole('radio', { name: /^\w[\w ]* \d+$/ })],
    });
  });
}
