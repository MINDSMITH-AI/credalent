import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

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
  // AIV-P1-556 Scenario: Existing jobs keep working: a job from before seniority reads its role and "not set".
  await expect(page.getByText('AI and LLM engineering · Seniority: not set')).toBeVisible();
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
  await expect(row(page, 'Cost and reliability')).toContainText('Developing (2 of 5)Does routine tasks alone.');
  // AIV-P1-557: the level the job needs reads as its word with its number.
  await row(page, 'LLM systems in production')
    .getByRole('button', { name: /^Show details/ })
    .click();
  await expect(row(page, 'LLM systems in production')).toContainText('Advanced (4 of 5)');
  await expectAccessible(page);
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
