import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectKeyboardPath } from './a11y.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-012: AP's workspace "Demo" (seed.ts): Senior AI Engineer has version 2 approved by the Head of Engineering on
// 12 Nov 2026, superseding version 1. The Head of Engineering is its granted hiring owner.
const AP = 'ap@example.com';

/** Opens the Senior AI Engineer rubric from the Jobs list and returns its URL. */
async function openRubric(page: Page) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page.getByRole('link', { name: /^1\. Scoring guide/ }).click();
  await expect(page).toHaveURL(/\/rubric$/);
  return page.url();
}

// "What the job needs" (R-Rubric artboard, AIV-P1-508): a list, one item per competency, each with its "Show details
// for …" toggle; a row is the list item that holds that toggle.
const needs = (page: Page) => page.getByRole('list', { name: 'What the job needs' });
const row = (page: Page, name: string) =>
  needs(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Show details for ${name}`, exact: true }) });
const toggles = (page: Page) => needs(page).getByRole('button', { name: /^Show details for / });

test('Scenario: Approved rubric version 2', async ({ page }) => {
  await signIn(page, { email: AP });
  await openRubric(page);
  // The six competencies, each with its weight.
  await expect(toggles(page)).toHaveCount(6);
  await expect(needs(page).getByText(/^\d+%$/)).toHaveText(['25%', '20%', '15%', '15%', '10%', '15%']);
  await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
  for (const name of ['Arabic and bilingual NLP', 'Product judgement'])
    await expect(row(page, name)).toContainText('Suggested by Credalent, accepted');
  await expect(row(page, 'LLM systems in production')).not.toContainText('Suggested by Credalent');
  // AIV-P1-165: each level carries its one-line meaning, in the competency's details.
  await row(page, 'Cost and reliability')
    .getByRole('button', { name: /^Show details/ })
    .click();
  await expect(row(page, 'Cost and reliability')).toContainText('Level 2 of 5Does routine tasks alone.');
});

// AIV-P1-508 "The rubric page draws the artboard".
test('Scenario: The rubric page draws the artboard', async ({ page }) => {
  await signIn(page, { email: AP });
  await openRubric(page);
  await expect(page.getByRole('heading', { name: 'Senior AI Engineer', level: 1 })).toBeVisible();
  await expect(page.getByText('The scoring guide every candidate is scored against.')).toBeVisible();
  await expect(page.getByRole('heading', { name: '6 competencies', level: 3 })).toBeVisible();
  await expect(page.getByText(/^\d mandatory · weights total 100%$/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Version 2', level: 3 })).toBeVisible();
  await expect(page.getByText('Editing a weight creates version 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hiring owner: Head of Engineering', level: 3 })).toBeVisible();
  await expect(page.getByText('Optional review before you approve')).toBeVisible();
  // The list's state chip beside its heading (the job header carries its own badge).
  await expect(
    page
      .getByRole('heading', { name: 'What the job needs', level: 2 })
      .locator('..')
      .getByText('Approved', { exact: true }),
  ).toBeVisible();
  const llm = row(page, 'LLM systems in production');
  await expect(llm.getByText('Mandatory', { exact: true })).toBeVisible();
  await llm.getByRole('button', { name: /^Show details/ }).press('Enter');
  for (const heading of ['Target level', 'Counts as evidence', 'Does not count'])
    await expect(llm.getByRole('heading', { name: heading })).toBeVisible();
  await expect(llm.getByText('Years of experience, certificates alone, tool lists.')).toBeVisible();
  // The assistant strip: its suggested question opens Ask Credalent with it.
  await expect(page.getByText('Ask Credalent, or let your agent do it')).toBeVisible();
  await expect(page.getByText('get_job', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Compare with our last scoring guide for a similar job' }).click();
  const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('Compare with our last scoring guide for a similar job')).toBeVisible();
});

test('Scenario: Scoring definitions say claims count zero', async ({ page }) => {
  await signIn(page, { email: AP });
  await openRubric(page);
  // AIV-P1-165: the definitions are collapsed under their toggle.
  await expect(page.getByRole('definition').last()).toBeHidden();
  await page.getByText('Show scoring definitions').click();
  await expect(page.getByRole('definition').last()).toHaveText('Stated, with nothing to inspect. Counts as zero.');
  await expect(page.getByRole('term').last()).toHaveText('Claim only');
});

test('Scenario: Approval history and what success means', async ({ page }) => {
  await signIn(page, { email: AP });
  await openRubric(page);
  const history = page.getByRole('listitem').filter({ hasText: /^Version \d/ });
  await expect(history).toHaveText([
    'Version 2, approved 12 November 2026 by Head of Engineering',
    'Version 1, replaced by a newer version · Product judgement raised from 10% to 15%; Arabic NLP changed to desirable.',
  ]);
  await expect(page.getByText('Editing a weight creates a new version that needs approval again.')).toBeVisible();
  await expect(
    page.getByText(
      'Within six months, a bilingual assistant that answers merchant questions in English and Arabic is live, ' +
        'measured against an evaluation set, and running within an agreed cost per request.',
    ),
  ).toBeVisible();
});

test('Scenario: Hiring owner can read; an interviewer not on this job gets 403', async ({ page, context }) => {
  await signIn(page, { email: AP });
  const url = await openRubric(page);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto(url);
  await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
  // A reader: no edit, no approval and no assistant strip.
  await expect(page.getByRole('button', { name: 'Edit scoring guide' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve scoring guide' })).toHaveCount(0);
  await expect(page.getByText('Ask Credalent, or let your agent do it')).toHaveCount(0);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'rami@example.com' });
  const refused = await page.goto(url);
  expect(refused?.status()).toBe(403);
  // Nothing of the job reaches the response: no competency, and opaque ids only in the URL.
  const body = (await refused?.text()) ?? '';
  // Not "LLM systems in production": the message catalogue every page ships holds it as static sample copy.
  expect(body).not.toContain('Cost and reliability');
  expect(body).not.toContain('Arabic and bilingual NLP');
  // Nor a candidate seeded on the job.
  expect(body).not.toContain('Sara Al Qahtani');
  expect(url).toMatch(/\/app\/jobs\/[0-9a-f-]{36}\/rubric$/);
});

// AIV-P1-190: the demo QA Automation Engineer rubric (seed.ts) keeps "Test automation design", the starter that has
// code anchors in catalogue version 2 (migration 0029), and "Communication", which has none.
test('Scenario: The rubric shows the anchors; a competency without anchors shows nothing new', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'QA Automation Engineer' }).click();
  await page.getByRole('link', { name: /^1\. Scoring guide/ }).click();
  const summary = page.getByText('What each level looks like in code');
  await expect(summary).toHaveCount(1);
  await expect(row(page, 'Communication')).not.toContainText('What each level looks like in code');
  const anchored = row(page, 'Test automation design');
  // The anchors are in the competency's details (AIV-P1-508).
  await anchored.getByRole('button', { name: /^Show details/ }).click();
  const level1 = anchored.getByRole('definition').first();
  await expect(level1).toBeHidden();
  // Opens with Enter and closes with Space, from the keyboard, with a visible focus ring.
  // Reached by Tab, so the ring (:focus-visible) shows: a scripted focus after a click shows none.
  await summary.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(summary).toBeFocused();
  expect(await summary.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(level1).toHaveText(
    "Tests only check that a page loads or a call returns; fixed sleeps instead of waits on a condition; tests depend on each other's order or shared state.",
  );
  await expect(anchored.getByRole('term')).toHaveText(['Level 1', 'Level 3', 'Level 5']);
  await expect(anchored.getByRole('definition').nth(1)).toContainText('Assertions on behaviour');
  await expect(anchored.getByRole('definition').nth(2)).toContainText('Edge and failure cases covered');
  for (const theme of themes) {
    await page.context().addCookies([{ name: 'theme', value: theme, url: page.url() }]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await anchored.getByRole('button', { name: /^Show details/ }).click();
    await page.getByText('What each level looks like in code').focus();
    await page.keyboard.press('Enter');
    await expect(level1).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Space');
    await expect(level1).toBeHidden();
  }
});

for (const theme of themes) {
  test(`axe passes on the scoring guide (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openRubric(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
    await expectAccessible(page);
    // Every control by Tab, in reading order, with a visible focus ring (AIV-P1-508).
    await expectKeyboardPath(page);
    await toggles(page).first().click();
    await expectAccessible(page);
    await expect(page).toHaveScreenshot(`rubric-${theme}.png`, { fullPage: true });
  });
}
