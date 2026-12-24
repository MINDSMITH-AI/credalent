import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { fitLine, seededRank } from './demo.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-113 and AIV-P1-046 (questions for the weakest areas, each citing its source, with the AI stubbed so the
// wording here is the fixture's), a step of J2: suggested interview questions, shown since AIV-P1-264 as Simple mode's "Ask in the
// interview" (board S.4): the two weakest areas. In AP's workspace "Demo" (seed.ts) Sara Al Qahtani has two gaps on
// Senior AI Engineer: "Product judgement", proven below the job's need by a
// submitted repository, and "Arabic and bilingual NLP", a claim from the Round 1 notes. The model is stubbed at the
// port: ai-fixtures.json answers the prompt that starts "Suggest interview questions for the gaps below." with two
// questions for each. How a claim and inspected work are drawn is SuggestedQuestions.test.tsx; who may read the stored set
// is tests/integration/src/decisions.test.ts.
const AP = 'ap@example.com';
const SARA = 'Sara Al Qahtani';

/** Opens a candidate's profile from Senior AI Engineer's ranking by keyboard. */
async function openProfile(page: Page, name: string) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  await page.getByRole('table', { name: 'Ranked candidates' }).getByRole('link', { name, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

const block = (page: Page) => page.getByRole('region', { name: 'Ask in the interview' });

test('Scenario: Questions for each gap, each cited, and her score, stage and rank are unchanged', async ({ page }) => {
  await signIn(page, { email: AP });
  await openProfile(page, SARA);
  const suggest = block(page).getByRole('button', { name: 'Suggest interview questions' });
  // A retry, or a local database an earlier run left, already holds the stored set: it is shown with no button, and
  // every assertion below holds for it as well.
  if (await suggest.isVisible()) await suggest.click();
  const product = block(page).getByRole('region', { name: 'Product judgement' });
  await expect(product.getByRole('listitem')).toHaveCount(2);
  await expect(product.getByRole('listitem').first()).toContainText(
    'Source: code.credalent.example/…/fastapi-ml-serve',
  );
  await expect(block(page).getByRole('region', { name: 'Arabic and bilingual NLP' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await expectAccessible(page);
  // Guidance only (AGENTS.md 1.5): the fit line, with her score and rank, and her stage read as before.
  await expect(page.getByText(await fitLine(SARA, await seededRank(1)), { exact: true })).toBeVisible();
  await expect(page.getByText('Senior AI Engineer · Round 1 complete', { exact: true })).toBeVisible();
});
