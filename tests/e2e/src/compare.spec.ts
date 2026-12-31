import { type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { seededScore } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, tickBox } from './gallery.ts';

// AIV-P1-047, Simple mode AIV-P1-265 (board S.5): compare the candidates ticked on the ranking, one row per competency, the
// strongest marked ★, computed lines, then the trade-offs. In AP's workspace "Demo" (seed.ts) on Senior AI Engineer,
// ranked Sara Al Qahtani, Arjun Menon, Huda Al Mansoori, Maria Santos and Daniel Novak, with the scores assess() stored
// from their seeded evidence (AIV-P1-073: read from the database, never typed here), then Tarek Mansour, not yet scored
// (no evidence, AIV-P1-325). Sara alone is suggested Interview, so she is the safest pick. The grid's marks and lines, the
// shortlist preview and an unavailable model are compare.test.ts and Compare.test.tsx; who may compare, a wrong id and
// the 2-to-10 rule are loadCompare.test.ts. The model is stubbed at the port: ai-fixtures.json answers the
// trio's trade-offs prompt, and fails the prompt for Arjun and Huda alone with a 503.
const AP = 'ap@example.com';

/** Ticks the named candidates on Senior AI Engineer's ranking and opens their comparison from the bulk bar. */
async function compare(page: Page, names: readonly string[]) {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  const job = page.getByRole('link', { name: 'Senior AI Engineer' });
  await hydrated(job); // a click before React has hydrated the link is lost
  await job.click();
  // The navigation lands when `next dev` has (re)compiled the route: over 5 s on a CI runner (run 48255859715).
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent', { timeout: 30_000 });
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  for (const name of names) await tickBox(table.getByRole('checkbox', { name: `Select ${name}` }));
  await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Compare candidates' })).toBeVisible({ timeout: 30_000 });
}
const grid = (page: Page) => page.getByRole('table', { name: 'Candidates compared competency by competency' });
const lines = (page: Page) => page.getByRole('region', { name: 'What the figures say' });
const tradeoffs = (page: Page) => page.getByRole('region', { name: 'How they differ' });
const TRIO = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'] as const;

test('Scenario: Three compared, one row per competency, with computed stars and recommendation lines', async ({
  page,
}) => {
  await compare(page, TRIO);
  const [sara, arjun, huda] = await Promise.all([seededScore(TRIO[0]), seededScore(TRIO[1]), seededScore(TRIO[2])]);
  // AIV-P1-495: inside the job's frame: its header (the page's one h1) and stage tabs, and the job in the title.
  await expect(page).toHaveTitle('Compare · Senior AI Engineer · Credalent');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Senior AI Engineer');
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(1);
  // Each column (AIV-P1-513): the name first (AIV-P1-787), the Ring of the backed score, named in the one notation (AIV-P1-328), "Top pick"
  // or "Meets N of M", and the suggestion. Sara's checked repository verifies most of her match.
  await expect(grid(page).getByRole('columnheader')).toHaveText([
    'CompetencyBacked by evidenceRests on a claimUnknown',
    `Sara Al Qahtani${sara.backed}backed★Top pickInterview`,
    new RegExp(`^Arjun Menon${arjun.backed}backedMeets \\d+ of 6Needs evidence$`),
    new RegExp(`^Huda Al Mansoori${huda.backed}backedMeets \\d+ of 6Needs evidence$`),
  ]);
  await expect(lines(page)).toContainText('Sara Al Qahtani is the safest pick');
  await expect(lines(page)).toContainText(
    `${sara.backed - arjun.backed} points ahead on score, and ${sara.verifiedPercent}% of it is confirmed by a second source.`,
  );
  // "Change candidates" goes back to the ranking with the same three still ticked.
  await page.getByRole('link', { name: 'Change candidates' }).click();
  await expect(page.getByRole('region', { name: 'Bulk actions' }).getByRole('status')).toHaveText('3 selected');
});

test('Scenario: Trade-offs cite evidence', async ({ page }) => {
  await compare(page, TRIO);
  // Nothing is shown, and no model is asked, until a person asks.
  await expect(tradeoffs(page).getByRole('listitem')).toHaveCount(0);
  await tradeoffs(page).getByRole('button', { name: 'Show how they differ' }).click();
  const huda = tradeoffs(page).getByRole('list', { name: 'Huda Al Mansoori' }).getByRole('listitem');
  // The model only picks: the fixture quotes part of the line and part of the excerpt, and each is shown whole.
  await expect(huda).toHaveText([
    'Huda Al Mansoori is the only one compared with verified work on Arabic and bilingual NLP. Source: Huda Al Mansoori’s assessment',
    /^Cited evidence for Huda Al Mansoori:.*arabic-ocr: public and documented, with most commits their own\.Source: /,
  ]);
  await expect(huda.first().getByRole('link', { name: 'Huda Al Mansoori', exact: true })).toHaveAttribute(
    'href',
    /^\/app\/candidates\/[0-9a-f-]{36}\?job=[0-9a-f-]{36}$/,
  );
  // AIV-P1-495: no sentence cites nothing: a fact links the assessment it is written from, a piece of work its item.
  for (const item of await huda.all())
    await expect(item.getByRole('link').last()).toHaveAttribute('href', /^\/app\/candidates\//);
  await expectAccessible(page);
  // Cited work is highlighted with its source and links to that item on the candidate's profile.
  const work = tradeoffs(page).getByRole('list', { name: 'Sara Al Qahtani' }).getByRole('listitem').nth(1);
  await expect(work).toContainText('Cited evidence for Sara Al Qahtani:');
  await expect(work.locator('mark')).toHaveText('cited evidence authored 412 of 460 commits');
  await expect(work).toContainText('Source: llm-eval-harness');
  // The gap between the highest and lowest stored backed score (whether claims could change it is unit-tested).
  const backed = (await Promise.all(TRIO.map((name) => seededScore(name)))).map((s) => s.backed);
  await expect(tradeoffs(page)).toContainText(
    `${Math.max(...backed) - Math.min(...backed)} points separate the 3 candidates.`,
  );
  // No one's claim range reaches the top backed score, so claims could not change the order.
  await expect(tradeoffs(page)).not.toContainText('If the open claims hold, they can change this order.');
  await work.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
  expect(new URL(page.url()).hash).toMatch(/^#evidence-[0-9a-f-]{36}$/);
});
