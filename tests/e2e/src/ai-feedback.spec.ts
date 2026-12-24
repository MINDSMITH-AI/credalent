import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { fitLine, seededRank } from './demo.ts';
import { expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';

// AIV-P1-126, a step of J2: a recruiter marks AI output on the candidate evidence profile helpful, not helpful, or
// corrected with a reason code, and nothing about the candidate changes. AP's workspace "Demo" (seed.ts): Sara Al
// Qahtani on Senior AI Engineer, with the questions ai-fixtures.json suggests for her gaps (suggested-questions.spec.ts).
const AP = 'ap@example.com';
const SARA = 'Sara Al Qahtani';
const THANKS = 'Thanks. This is recorded for this workspace and changes no score.';

async function openSara(page: Page) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('link', { name: 'Sara Al Qahtani', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
  const questions = page.getByRole('region', { name: 'Ask in the interview' });
  const suggest = questions.getByRole('button', { name: 'Suggest interview questions' });
  // Another spec, or an earlier run on a local database, may already have stored her questions.
  if (await suggest.isVisible()) await suggest.click();
  await expect(questions.getByRole('group', { name: 'Feedback on this question' }).first()).toBeVisible();
}

test('Scenario: Correct the explanation and mark the rank line, and nothing else changes', async ({ page }) => {
  await signIn(page, { email: AP });
  await openSara(page);
  // Her fit line from the stored assessment (seed.ts), before any feedback.
  const fit = await fitLine(SARA, await seededRank(1));
  const why = page.getByRole('group', { name: 'Feedback on this explanation' });
  await why.getByRole('button', { name: 'Correct…' }).click();
  await choose(why.getByLabel('Reason'), { label: 'Claim treated as evidence' });
  await why.getByRole('button', { name: 'Record' }).click();
  await expect(why.getByRole('status')).toHaveText(THANKS);

  const rank = page.getByRole('group', { name: 'Feedback on the rank line' });
  await rank.getByRole('button', { name: 'Helpful', exact: true }).click();
  await expect(rank.getByRole('status')).toHaveText(THANKS);
  await expectAccessible(page);
  // Her score, range and rank are as they were, after a reload too (AGENTS.md 1.5).
  await expect(page.getByText(fit, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(fit, { exact: true })).toBeVisible();
});
