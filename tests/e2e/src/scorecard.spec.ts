import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { scoreText, seededScore } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { expectSharedHeader } from './pageHeader.ts';

// AIV-P2-004, a step of J3: the interview scorecard. In AP's workspace "Demo" (seed.ts) Daniel Novak's Round 1 on
// Senior AI Engineer is in progress with AP as its interviewer, and tests "Retrieval and evaluation" (a CV claim) and
// "Cost and reliability" (an incident review he submitted), each with two stored suggested questions. The page calls
// no model: ai-fixtures.json has no answer for it.
const AP = 'ap@example.com';
const NOTE = 'Walked through the 200-question set he built';
/** Daniel's score as seed.ts stored it, assessed 14 Nov, in the one notation (AIV-P1-073: read, never typed). */
const score = async () => scoreText(await seededScore('Daniel Novak')).caption;
const WAITS = 'Submitting needs the preview of your ratings, which is unavailable now.';

/** Opens Daniel's scorecard from the Interviews list. */
async function openScorecard(page: Page) {
  await page.goto('/app/interviews?show=list');
  await page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('link', { name: 'Open scorecard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Daniel Novak' })).toBeVisible();
  await expectSharedHeader(page, 'Round 1 scorecard: Daniel Novak', 'Interviews');
}

// AIV-P1-714: one competency is drawn at a time, chosen from the list; the tabs hold the guide, the notes and the review.
const choose = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Competencies' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
const openTab = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Scorecard sections' })
    .getByText(new RegExp(`^${name}`))
    .click();
const card = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
// The competency's name is a visually hidden span in the legend, which the browser's accessible name sets off with a space.
const rating = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name: new RegExp(`^Your assessment ?: ${name}$`) });
// Playwright does not read a disabled fieldset with role="radiogroup" as disabled, so the state is checked on a radio.
const ratingRadio = (page: Page, name: string) => rating(page, name).getByRole('radio', { name: 'Not shown' });
// A question's marks are one radio group (AIV-P1-694); "Clear mark" beside it is the way back to no mark.
const question = (page: Page, number: number) =>
  card(page, 'Cost and reliability').getByRole('radiogroup', { name: `Question ${number}` });
const notAsked = (page: Page, number: number) => question(page, number).getByRole('radio', { name: 'Not asked' });

/** Marks a question "Not asked", or clears it, by keyboard: a retry, or a local database an earlier run left, may hold it already. */
async function setNotAsked(page: Page, number: number, on: boolean) {
  const radio = notAsked(page, number);
  if ((await radio.isChecked()) === on) return;
  if (on) {
    await radio.focus();
    await page.keyboard.press('Space');
  } else {
    await card(page, 'Cost and reliability')
      .getByRole('listitem')
      .filter({ has: page.getByRole('radiogroup', { name: `Question ${number}` }) })
      .getByRole('button', { name: 'Clear mark' })
      .focus();
    await page.keyboard.press('Enter');
  }
  await expect(radio).toBeChecked({ checked: on });
}

// The second test saves the draft the later ones read.
test.describe.configure({ mode: 'serial' });

test('Scenario: Scorecard shows what to test', async ({ page }) => {
  await signIn(page, { email: AP });
  await openScorecard(page);
  const retrieval = card(page, 'Retrieval and evaluation');
  await expect(retrieval.getByRole('heading', { level: 2 })).toHaveText('Retrieval and evaluation · weight 20%');
  await retrieval.getByRole('button', { name: 'View supporting evidence' }).click();
  // AIV-P1-165 §10/§11: a CV claim shows its stored strength, as on the profile and in Compare, named a claim beside it.
  await expect(retrieval.getByText('Supporting', { exact: true })).toBeVisible();
  await expect(retrieval.getByText('Claim, not yet shown in work', { exact: true })).toBeVisible();
  // A claim's words are shown plain, never highlighted (AGENTS.md 1.6).
  await expect(retrieval.getByText('raised answer accuracy from 71% to 88%', { exact: true })).toBeVisible();
  await expect(retrieval.locator('mark')).toHaveCount(0);
  await expect(retrieval.getByText(/^Limit:/)).toHaveCount(1);
  await expect(retrieval.getByText('A claim, not inspected work. It counts zero in the score.')).toBeVisible();

  await choose(page, 'Cost and reliability');
  const cost = card(page, 'Cost and reliability');
  await cost.getByRole('button', { name: 'View supporting evidence' }).click();
  // Inspected work is highlighted.
  await expect(cost.locator('mark')).toHaveText(
    'cited evidence rolled back the index change and restored search within the hour',
  );
  // No overall or AI judgement of the person: the only choices are a rating per competency and the recommendation;
  // the other radio groups mark whether each question was asked (AIV-P1-694).
  await expect(page.getByRole('radiogroup', { name: /^(Your assessment|Next-stage recommendation)/ })).toHaveCount(1);
  await expect(page.getByRole('radiogroup', { name: /^Question \d+$/ })).toHaveCount(2);
  // The tabs, the current competency's rating and its two questions.
  await expect(page.getByRole('radiogroup')).toHaveCount(4);
  await openTab(page, 'Meeting notes');
  // The "Meeting summary" panel (AIV-P1-115) is the interviewer's own pasted text, allowed on this page by the owner's
  // decision of 24 Nov 2026: only the word "summary" is allowed in it, and nowhere else on the page.
  const summaryPanel = page.getByRole('region', { name: 'Meeting summary' });
  await expect(summaryPanel).toBeVisible();
  await expect(summaryPanel).not.toContainText(/overall|communication|english|confidence|attitude|soft.skill/i);
  await summaryPanel.evaluate((panel) => panel.remove());
  await expect(page.getByRole('main')).not.toContainText(
    /overall|summary|communication|english|confidence|attitude|soft.skill/i,
  );
  await expectAccessible(page);
});

test('Scenario: Rate and note, and a competency that was not tested stays a gap: by keyboard, saved, and kept on reopening', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await openScorecard(page);

  // Rate "Retrieval and evaluation" with the arrow keys.
  const retrieval = rating(page, 'Retrieval and evaluation');
  await retrieval.getByRole('radio', { name: 'Not shown' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const clearly = retrieval.getByRole('radio', { name: 'Clearly shown' });
  await expect(clearly).toBeChecked();
  await expect(clearly).toBeFocused();
  // Tab moves on past "What each answer does" (the fold beside the rating) to the note.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const note = card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard');
  await expect(note).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(NOTE);

  // Mark both questions of "Cost and reliability" as not asked. An earlier run (a retry, or a local database) saved both
  // marks in "Demo": open the second again first, so the first mark alone leaves the rating enabled.
  await choose(page, 'Cost and reliability');
  await setNotAsked(page, 2, false);
  await setNotAsked(page, 1, true);
  await expect(ratingRadio(page, 'Cost and reliability')).toBeEnabled();
  await setNotAsked(page, 2, true);
  await expect(ratingRadio(page, 'Cost and reliability')).toBeDisabled();
  await expect(card(page, 'Cost and reliability').getByText('Not assessed in this round · stays a gap')).toBeVisible();

  // A recommendation is not a decision.
  await openTab(page, 'Review and submit');
  await page.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' }).check();

  const save = page.getByRole('button', { name: 'Save and close' });
  await save.focus();
  await page.keyboard.press('Enter');
  // AIV-P1-710: opened from the list, it returns to that list view.
  await expect(page).toHaveURL(/\/app\/interviews\?show=list$/);
  // Nothing moved: his interview is still in progress and still listed.
  await page.goto('/app/interviews?show=list');
  await expect(page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('cell').nth(5)).toHaveText(
    'In progress',
  );

  await openScorecard(page);
  await expect(rating(page, 'Retrieval and evaluation').getByRole('radio', { name: 'Clearly shown' })).toBeChecked();
  await expect(card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard')).toHaveValue(NOTE);
  await choose(page, 'Cost and reliability');
  await expect(notAsked(page, 1)).toBeChecked();
  await expect(notAsked(page, 2)).toBeChecked();
  await expect(ratingRadio(page, 'Cost and reliability')).toBeDisabled();
  await expect(card(page, 'Cost and reliability').getByText('Not assessed in this round · stays a gap')).toBeVisible();
  await openTab(page, 'Review and submit');
  await expect(page.getByRole('radio', { name: 'Recommend for the Round 2 shortlist' })).toBeChecked();
  // Daniel's evidence score is still the stored one, here and on the ranking; his stage is as it was.
  await expect(page.getByRole('img', { name: await score() }).first()).toBeVisible();
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const ranked = page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('row')
    .filter({ hasText: 'Daniel Novak' });
  // AIV-P2-007: the line under his name is his round, still under way: the scorecard draft changed nothing.
  await expect(ranked).toContainText('Round 1 in progress');
  const daniel = await seededScore('Daniel Novak');
  await expect(ranked).toContainText(scoreText(daniel).cell);
});

test('Scenario: Opened from a job, the scorecard keeps that job and returns to its Interviews tab (AIV-P1-710)', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await page.getByRole('link', { name: /^5\. Interviews/ }).click();
  await expect(page).toHaveURL(/\/app\/jobs\/[^/]+\/interviews/);
  const tab = new URL(page.url()).pathname;
  await page.getByRole('row').filter({ hasText: 'Daniel Novak' }).getByRole('link', { name: 'Open scorecard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Daniel Novak' })).toBeVisible();
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'Jobs' })).toBeVisible();
  await expect(crumbs.getByRole('link', { name: 'Interviews' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Jobs' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save and close' }).click();
  await expect(page).toHaveURL(new RegExp(`${tab}`));
});

// A document Daniel sent after his assessment is not scored yet (seed.ts: the worker never runs here), so the
// assessment cannot preview a rating of his: "New evidence is still being scored". "Submit needs every competency rated
// or marked" is submit-scorecard.spec.ts, on a workspace of its own whose scores the assessment computed; the seeded
// interview stays open for the tests after this one.
test('Scenario: Submit waits for a preview of the ratings, and says why', async ({ page }) => {
  await signIn(page, { email: AP });
  await openScorecard(page);
  // AIV-P1-716: submitting is its own stage, after the ratings are in.
  await openTab(page, 'Review and submit');
  const submit = page.getByRole('button', { name: 'Submit scorecard' });
  // No preview, no submit (AGENTS.md 1.5): what a submit applies is what was shown (AIV-P2-006).
  await expect(page.getByText(WAITS)).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAccessibleDescription(WAITS);
  await expect(page.getByRole('img', { name: await score() }).first()).toBeVisible();
});

test('Scenario: Only the assigned interviewer or an admin edits: a hiring owner on the job reads it and changes nothing', async ({
  page,
  context,
}) => {
  await signIn(page, { email: AP });
  await openScorecard(page);
  const { pathname } = new URL(page.url());
  await context.clearCookies({ name: '__Host-credalent-session' });
  // The Head of Engineering is the hiring owner of Senior AI Engineer in "Demo", granted the job, not its interviewer.
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto(pathname);
  await expect(page.getByText(/^You can read this scorecard but not change it\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save and close' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit scorecard' })).toHaveCount(0);
  await expect(ratingRadio(page, 'Retrieval and evaluation')).toBeDisabled();
  // AP's draft is not theirs to read.
  await expect(
    rating(page, 'Retrieval and evaluation').getByRole('radio', { name: 'Clearly shown' }),
  ).not.toBeChecked();
  await expect(card(page, 'Retrieval and evaluation').getByLabel('What you saw or heard')).toHaveValue('');
});
