import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { addJobWithApprovedRubric, expectRanked, importCvsAndWait } from './steps.ts';

// AIV-P1-123: what the release flow's test stage checks on the freshly reseeded test environment (tools/seed, "Meridian
// Talent"), beside journeys.deployed.spec.ts (J0 smoke, every screen axe clean). Test only: it adds a job and CVs to the
// recruiter's workspace and calls the AI model for the rubric and the CVs. The session comes from sign-in.setup.ts.

// The seed's own figures, from the table tools/seed/src/cast.test.ts keeps equal to what assess() computes, so a
// changed cast changes this test's expectation with it and no number is typed twice.
const personas = readFileSync(new URL('../../../docs/00-product/personas.md', import.meta.url), 'utf8')
  .split('## Candidates\n\n')[1]
  ?.split('\n\n')[0];
const figures = new Map(
  (personas ?? '')
    .split('\n')
    .slice(2)
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .map(([, name = '', job = '', score = '']) => [name, { job, score: /^(\d+), up to (\d+)$/.exec(score) }] as const),
);

// The five design jobs of the seed (tools/seed/src/cast.ts JOBS).
const DESIGN_JOBS = [
  'Senior AI Engineer',
  'Senior Product Manager, Payments',
  'QA Automation Engineer',
  'Staff Backend Engineer',
  'Senior Product Designer',
];

// personas.md "Candidates": the four with figures, in the order the seed ranks them. Huda ties Arjun on the backed score
// and is above him on the claim range (the note under the table); Rana's 35 is above the lowest-ranked rest.
const RANKED = ['Sara Al Qahtani', 'Huda Al Mansoori', 'Arjun Menon', 'Rana Malik'];

test('the reseeded workspace lists the five design jobs @deployed', async ({ page }) => {
  // Four have an approved scoring guide (Active); Senior Product Designer's is a draft (Drafts).
  await page.goto('/app/jobs');
  for (const title of DESIGN_JOBS.slice(0, 4))
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  await page.goto('/app/jobs?filter=drafts');
  await expect(page.getByRole('link', { name: 'Senior Product Designer', exact: true })).toBeVisible();
});

test('the reseeded Senior AI Engineer ranking shows each seeded candidate at the persona figures, in order @deployed', async ({
  page,
}) => {
  await page.goto('/app/jobs');
  const href = await page.getByRole('link', { name: 'Senior AI Engineer', exact: true }).getAttribute('href');
  expect(href, 'the seeded job is missing: was the test environment reseeded?').toBeTruthy();
  // An active job's link already ends in /candidates (jobHref); a draft's in /rubric.
  await page.goto(`${href?.replace(/\/(rubric|candidates)$/, '')}/candidates`);
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  const boxes = table.getByRole('checkbox', { name: /^Select [A-Z]/ });
  for (const [i, name] of RANKED.entries()) await expect(boxes.nth(i)).toHaveAccessibleName(`Select ${name}`);
  for (const name of RANKED) {
    const score = figures.get(name)?.score;
    expect(score, `${name} is not in personas.md`).toBeTruthy();
    const row = table.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText(`${score?.[1]}%`);
    await expect(row).toContainText(`up to ${score?.[2]} if claims hold`);
  }
});

test('a new job gets its rubric approved, takes in CVs and ranks them by evidence @deployed', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const jobPath = await addJobWithApprovedRubric(page, `Senior AI Engineer (stage ${new Date().toISOString()})`);
  await importCvsAndWait(page, jobPath, 2, 10 * 60_000);
  await expectRanked(page, jobPath, 2);
});
