import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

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
  await expect(
    page.getByText(/^Everyone across your jobs who is in a live process: \d+ people on \d+ jobs?\./),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: /^All jobs \d+$/ })).toBeChecked();

  const sara = personRow(page, 'Sara Al Qahtani');
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText('Senior AI Engineer');
  const score = await seededScore('Sara Al Qahtani');
  await expect(sara).toContainText(String(score.backed));
  await expect(sara).toContainText(`up to ${score.upTo} if claims hold`);
  await expect(sara).toContainText(`${score.meets} of ${score.count}`);
  await expect(sara.getByRole('link', { name: 'Sara Al Qahtani', exact: true })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]+\?job=[0-9a-f-]+$/,
  );
  await expect(page.getByText(/^Showing \d+ people, furthest along first\./)).toBeVisible();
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

test('Scenario: One job tab, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/candidates');
  const all = page.getByRole('radio', { name: /^All jobs \d+$/ });
  // AIV-P1-315 (#1126): before React hydrates, the arrow key moves the native radio with no handler, so the tab looks
  // chosen but the URL keeps no job. Press only once the tabs are hydrated.
  await hydrated(all);
  await all.focus();
  await page.keyboard.press('ArrowRight');
  const job = page.getByRole('radio', { name: /^Senior AI Engineer \d+$/ });
  await expect(job).toBeChecked();
  await expect(page).toHaveURL(/\/app\/candidates\?job=[0-9a-f-]+$/);
  await expect(personRow(page, 'Sara Al Qahtani')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('radio', { name: /^Senior AI Engineer \d+$/ })).toBeChecked();
});

// AIV-P1-372: the footer is one sentence with "Jobs" a link inside it, at every width, and focus reaches the link.
for (const width of [1440, 1024, 390]) {
  test(`Scenario: The footer stays one sentence at ${width}px, link reachable by keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, { email: AP });
    await page.goto('/app/candidates');
    // The element holding the sentence text: unfixed, the text is loose flex items and this is the footer row itself.
    const sentence = page.getByText(/^Showing \d+ people?, furthest along first\./);
    await expect(sentence).toContainText('open the job from Jobs.');
    // Fails without the span wrapper in DataTable: the match is then the flex row (a DIV). The span is the row's one
    // flex item, so its computed display is block, not inline.
    expect(await sentence.evaluate((e) => e.tagName)).toBe('SPAN');
    const link = sentence.getByRole('link', { name: 'Jobs', exact: true });
    await expect(link).toBeVisible();
    // Tab (not focus()) to the link: it is reachable and shows a focus ring.
    for (let i = 0; i < 80 && !(await link.evaluate((e) => e === document.activeElement)); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(link).toBeFocused();
    expect(await link.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none');
  });
}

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
