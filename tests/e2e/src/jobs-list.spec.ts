import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-006: AP's workspace "Demo" has the five demo jobs (seed.ts). Not Alex's
// "Demo Hiring Co", where the add-job spec adds jobs.
const AP = 'ap@example.com';

// AIV-P1-507: each job is a card (an article); its title is the card's link.
const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title, exact: true }) });

test('Scenario: The seeded workspace draws a card per open job, in three tabs', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  // Four approved jobs are Open and the draft scoring guide is under Drafts (seed.ts).
  for (const name of ['Open 4', 'Drafts 1', 'Closed 0']) await expect(page.getByRole('radio', { name })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  const sae = card(page, 'Senior AI Engineer');
  // AIV-P1-670: a status chip with its word, the place as chips, the three figures with their basis, one action.
  await expect(sae.getByText('Open', { exact: true })).toBeVisible();
  await expect(sae).toContainText('Engineering');
  await expect(sae).toContainText('DIFC, Dubai');
  // The three figures, then awaiting review and the interview counts (AIV-P1-711).
  await expect(sae.getByRole('term')).toHaveText([
    'CVs added',
    'Assessed',
    'In decision packs',
    'Awaiting review',
    'To schedule',
    'Upcoming',
    'Scorecards due',
  ]);
  await expect(sae.getByText('Observed', { exact: true })).toBeVisible();
  // AIV-P1-711: seeded interviews exist on this job, so each interview count links to its Interviews tab. AP has a
  // scorecard due there, which is the card's one next action ("Open scorecard") and goes to the same tab.
  for (const tab of ['to-schedule', 'upcoming'])
    await expect(sae.locator(`a[href$="/interviews?tab=${tab}"]`)).toHaveCount(1);
  await expect(sae.locator('a[href$="/interviews?tab=scorecards-due"]')).toHaveCount(2);
  await expect(sae.getByRole('link', { name: 'Open scorecard' })).toHaveAttribute(
    'href',
    /\/app\/jobs\/[0-9a-f-]{36}\/interviews\?tab=scorecards-due$/,
  );
  await expect(sae.getByRole('link', { name: 'See shortlist' })).toHaveCount(0);
  await expect(sae.getByRole('link')).toHaveCount(5);
  await expectAccessible(page);
});

test('Scenario: A job without an approved scoring guide is a draft: dashes, never zeros, and Finish job', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs?filter=drafts');
  const draft = card(page, 'Senior Product Designer');
  await expect(draft.getByText('Draft', { exact: true })).toBeVisible();
  await expect(draft).toContainText('Design');
  await expect(draft).toContainText('Abu Dhabi');
  // Nothing is assessed before approval, and it says so for every figure and count (AGENTS.md 1.7).
  await expect(draft.getByRole('definition')).toHaveText([
    '–Not yet available',
    '–Not yet available',
    '–Not yet available',
    '–Not yet available',
    '–Not yet available',
    '–Not yet available',
    '–Not yet available',
  ]);
  await expect(draft.getByText('Scoring guide saved, not approved yet.')).toBeVisible();
  await expect(draft.getByRole('link', { name: 'Finish job' })).toHaveAttribute('href', /\/rubric$/);
});

test('Scenario: Each tab has a plain empty state', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs?filter=closed');
  await expect(page.getByText('A job you close moves here, with its record kept.')).toBeVisible();
});

// mutation check: made the drafts filter match every row -> this test failed (the tab read "Drafts 5")
test('Scenario: Filter to drafts, by keyboard, kept in the URL', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto('/app/jobs');
  await expect(page.getByRole('radio', { name: 'Open 4' })).toBeChecked();
  await hydrated(page.getByRole('radio', { name: 'Open 4' }));
  await page.getByRole('radio', { name: 'Open 4' }).focus();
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
  // The three figures, the same for both; the interview counts are the viewer's own (scorecards due), so they are left out.
  const cells = async (p: Page) =>
    (await card(p, 'Senior AI Engineer').getByRole('definition').allTextContents()).slice(0, 3);
  const adminSees = await cells(page);
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto('/app/jobs');
  await expect(card(page, 'Senior AI Engineer')).toHaveCount(1);
  expect(await cells(page)).toEqual(adminSees);
  // Head of Engineering is granted the jobs they own (seed.ts), never Senior Product Manager, Payments.
  await expect(card(page, 'Senior Product Manager, Payments')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^Open \d+$/ })).not.toHaveAccessibleName('Open 4');
});
