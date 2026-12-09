import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { expectRefused } from './refused.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P2-096, journey J3: a recruiter plans a job's interview rounds and plans the next round of a held interview. A
// workspace of its own, one job per theme with an approved rubric and one candidate whose Round 1 is completed, so the
// seeded "Demo" interviews other specs read are never changed here.
let creator: string;
/** An admin in a workspace of their own, whose default rounds the job tests above never read. */
let defaults: string;
const jobOf = new Map<string, string>();

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+rounds-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Rounds ${stamp}`);
  defaults = `alex+round-defaults-${stamp}@example.com`;
  await approvedWorkspace(defaults, `Round defaults ${stamp}`);
  for (const theme of themes) {
    const { jobId } = await jobWithInterview(made, {
      title: `Platform Engineer ${theme}`,
      candidate: `Priya Nair ${theme}`,
      held: true,
    });
    jobOf.set(theme, jobId);
  }
  // AIV-P1-302: the refused actions' own job, whose plan already has a Round 2.
  const { jobId } = await jobWithInterview(made, {
    title: 'Platform Engineer refused',
    candidate: 'Priya Nair',
    held: true,
    rounds: [
      { name: 'Phone screen', format: 'phone', competencyIds: [] },
      { name: 'Technical', format: 'video_call', competencyIds: null },
    ],
  });
  jobOf.set('refused', jobId);
});

/** The Interviews list's tabs, by keyboard: arrow keys move between them, as interviews.spec.ts does. */
async function showTab(page: Page, to: 'Ongoing' | 'Completed') {
  const checked = page.getByRole('radio', { name: /^(Ongoing|Completed)/, checked: true });
  await hydrated(checked);
  await checked.focus();
  await page.keyboard.press(to === 'Completed' ? 'ArrowRight' : 'ArrowLeft');
  await expect(page.getByRole('radio', { name: new RegExp(`^${to}`) })).toBeChecked();
}

const round = (page: Page, n: number) =>
  page
    .getByRole('region', { name: 'Interview rounds' })
    .getByRole('listitem')
    .nth(n - 1);

for (const theme of themes) {
  test(`Scenario: Plan the job's rounds and the next round, by keyboard, axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/jobs/${jobOf.get(theme)}/interviews`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    // AIV-P1-292 Scenario: Interviews list first; the rounds read as one line with "Edit rounds". The job's one interview
    // is held, so it is on the Completed tab, which the list opens on with nothing ongoing (AIV-P1-321).
    await expect(page.getByRole('radio', { name: /^Completed/ })).toBeChecked();
    const list = page.getByRole('row').filter({ hasText: `Priya Nair ${theme}` });
    await expect(list).toBeVisible();
    const summary = page.getByText('3 rounds: Round 1, Round 2, Round 3', { exact: true });
    await expect(summary).toBeVisible();
    const editRounds = page.getByRole('button', { name: 'Edit rounds' });
    await expect(editRounds).toHaveAttribute('aria-expanded', 'false');
    const below = await summary.evaluate(
      (line, table) => Boolean(table && table.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING),
      await list.elementHandle(),
    );
    expect(below).toBe(true);
    const editor = page.getByRole('region', { name: 'Interview rounds' });
    await expect(editor).toBeHidden();
    await expectAccessible(page);
    // AIV-P1-292 Scenario: Edit rounds expands in place, by keyboard; the focus moves to the editor's heading.
    await editRounds.focus();
    await page.keyboard.press('Enter');
    await expect(editRounds).toHaveAttribute('aria-expanded', 'true');
    await expect(editor.getByRole('heading', { level: 2, name: 'Interview rounds' })).toBeFocused();

    // Scenario: A job with no plan of its own starts from three rounds on the candidate's evidence gaps.
    await expect(editor.getByText('Three standard rounds until you change them.')).toBeVisible();
    await expect(editor.getByRole('listitem')).toHaveCount(3);
    await expectAccessible(page);

    // Scenario: Name each round, choose how it is held and what it tests; a screen may test nothing.
    await expect(async () => {
      await round(page, 1).getByLabel('Name').fill('Phone screen');
      await expect(round(page, 1).getByLabel('Name')).toHaveValue('Phone screen', { timeout: 1000 });
    }).toPass();
    await round(page, 1).getByLabel('How it is held').selectOption('Phone');
    await round(page, 1).getByRole('radio', { name: 'No competencies, the screening step only' }).check();
    await round(page, 2).getByLabel('Name').fill('Technical');
    await round(page, 2).getByLabel('How it is held').selectOption('In person');
    await round(page, 2).getByRole('radio', { name: 'Competencies I choose' }).check();
    await round(page, 2).getByRole('checkbox', { name: 'Debugging' }).uncheck();
    // A round the page loaded, moved by keyboard: the focus follows it (its ids came from the server's HTML).
    await round(page, 3).getByRole('button', { name: 'Move up, Round 3' }).focus();
    await page.keyboard.press('Enter');
    await expect(round(page, 2).getByRole('button', { name: 'Move up, Round 2' })).toBeDisabled();
    await expect(round(page, 2).getByRole('button', { name: 'Move down, Round 2' })).toBeFocused();
    await expect(round(page, 3).getByLabel('Name')).toHaveValue('Technical');
    await page.keyboard.press('Enter');
    await expect(round(page, 2).getByLabel('Name')).toHaveValue('Technical');
    await editor.getByRole('button', { name: 'Add a round' }).click();
    await expect(editor.getByRole('listitem')).toHaveCount(4);
    await round(page, 4).getByLabel('Name').fill('Panel');
    // Moved up by keyboard: the focus follows the round, so the next press moves it again.
    await round(page, 4).getByRole('button', { name: 'Move up, Round 4' }).focus();
    await page.keyboard.press('Enter');
    await expect(round(page, 3).getByLabel('Name')).toHaveValue('Panel');
    await expect(round(page, 3).getByRole('button', { name: 'Move up, Round 3' })).toBeFocused();
    // Round 1 already has an interview, so it stays in its place.
    await expect(round(page, 1)).toContainText('Interviews are booked for this round, so it keeps its place.');
    await expect(round(page, 1).getByRole('button', { name: 'Remove Round 1' })).toBeDisabled();
    await expect(round(page, 2).getByRole('button', { name: 'Move up, Round 2' })).toBeDisabled();
    await expectAccessible(page);

    // Saved by keyboard; it decides nothing and contacts nobody.
    await editor.getByRole('button', { name: 'Save rounds' }).focus();
    await page.keyboard.press('Enter');
    await expect(editor.getByRole('status')).toHaveText('Rounds saved.');
    await page.reload();
    await expect(page.getByText('4 rounds: Phone screen, Technical, Panel, Round 4', { exact: true })).toBeVisible();
    await hydrated(editRounds);
    await editRounds.click();
    await expect(editor.getByText('This job’s own rounds.')).toBeVisible();
    await expect(round(page, 2).getByLabel('Name')).toHaveValue('Technical');
    await expect(round(page, 2).getByRole('checkbox', { name: 'System design' })).toBeChecked();
    await expect(round(page, 2).getByRole('checkbox', { name: 'Debugging' })).not.toBeChecked();

    // Scenario: Plan the next round of a held interview, from the job's plan; nobody is contacted. Still nothing
    // ongoing, so the reloaded list is on Completed.
    await expect(page.getByRole('radio', { name: /^Completed/ })).toBeChecked();
    const plan = page.getByRole('button', { name: `Plan Technical for Priya Nair ${theme}` });
    await plan.click();
    await showTab(page, 'Ongoing');
    const row = page.getByRole('row').filter({ hasText: `Priya Nair ${theme}` });
    await expect(row.getByRole('cell').nth(1)).toHaveText('Technical');
    await expect(row.getByRole('cell').nth(4)).toHaveText('Not scheduled yet');
    await expect(row.getByRole('cell').nth(5)).toHaveText('System design');
    // Planned once: the held interview offers no second one.
    await showTab(page, 'Completed');
    await expect(plan).toHaveCount(0);
    await expectAccessible(page);

    // Scenario: A round that already has interviews cannot be removed or moved: Round 2 has one now.
    await page.reload();
    await hydrated(editRounds);
    await editRounds.click();
    await expect(round(page, 2).getByRole('button', { name: 'Remove Round 2' })).toBeDisabled();
    await expect(round(page, 3).getByRole('button', { name: 'Move up, Round 3' })).toBeDisabled();
    await expect(round(page, 4).getByRole('button', { name: 'Remove Round 4' })).toBeEnabled();
  });
}

test('Scenario: An admin sets the rounds every new job starts with', async ({ page }) => {
  await signIn(page, { email: defaults });
  await page.goto('/app/settings');
  await page.getByRole('link', { name: 'Edit rounds' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Interview rounds' })).toBeVisible();
  const editor = page.getByRole('region', { name: 'Interview rounds' });
  await expect(editor.getByText('The rounds every new job starts with.', { exact: false })).toBeVisible();
  // The default belongs to no scoring guide, so a round tests the gaps or nothing.
  await expect(round(page, 1).getByRole('radio', { name: 'Competencies I choose' })).toHaveCount(0);
  await expect(async () => {
    await round(page, 1).getByLabel('Name').fill('Recruiter screen');
    await expect(round(page, 1).getByLabel('Name')).toHaveValue('Recruiter screen', { timeout: 1000 });
  }).toPass();
  await editor.getByRole('button', { name: 'Save rounds' }).click();
  await expect(editor.getByRole('status')).toHaveText('Rounds saved.');
  await expectAccessible(page);
});

// AIV-P1-302: Alex is made an interviewer with no job granted after the page loaded; each action then shows the 403 page.
// SAFETY: mutation check: removed the not-found redirects in planNextRound and saveRoundPlan -> both tests failed
test('Scenario: A refused "Plan the next round" shows the No access page and plans nothing', async ({ page }) => {
  const jobId = jobOf.get('refused');
  const plan = page.getByRole('button', { name: 'Plan Technical for Priya Nair', exact: true });
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/interviews`);
  // Retried until React has hydrated: a tab chosen before that changes no list.
  await expect(async () => {
    await page.getByRole('radio', { name: /^Ongoing/ }).check({ force: true });
    await showTab(page, 'Completed');
    await expect(plan).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expectRefused(
    page,
    creator,
    sql`select round, status from interviews.interview where job_id = ${jobId} order by round`,
    () => plan.click(),
  );
});

// SAFETY: mutation check: removed the job visibility and interview.schedule checks in the module's saveRoundPlan -> this
// test failed (the stored plan had "Systems design"); without interview.schedule alone it passes, as the job is hidden
test('Scenario: A refused "Save rounds" shows the No access page and stores nothing; allowed, it saves', async ({
  page,
}) => {
  const jobId = jobOf.get('refused');
  const editor = page.getByRole('region', { name: 'Interview rounds' });
  const addRound = async () => {
    await page.goto(`/app/jobs/${jobId}/interviews`);
    await expect(async () => {
      await page.getByRole('button', { name: 'Edit rounds' }).click({ timeout: 1000 });
      await expect(editor).toBeVisible({ timeout: 1000 });
    }).toPass();
    await editor.getByRole('button', { name: 'Add a round' }).click();
    await round(page, 3).getByLabel('Name').fill('Systems design');
  };
  const save = editor.getByRole('button', { name: 'Save rounds' });
  await signIn(page, { email: creator });
  await addRound();
  await expectRefused(
    page,
    creator,
    sql`select rounds, updated_at from interviews.round_plans where job_id = ${jobId}`,
    () => save.click(),
  );
  await addRound();
  await save.click();
  await expect(editor.getByRole('status')).toHaveText('Rounds saved.');
});

// AIV-P1-381: the workspace default's page has one primary, "Save rounds"; the format select shows short, unclipped
// words, and a round's name field is a plain field (no placeholder that reads as a value).
test('Scenario: Interview rounds in Settings: Save rounds is the primary, short select labels, a real Name field', async ({
  page,
}) => {
  await signIn(page, { email: defaults });
  await page.goto('/app/settings/rounds');
  const editor = page.getByRole('region', { name: 'Interview rounds' });
  await expect(editor.locator(':is(a, button).bg-action')).toHaveText(['Save rounds']);
  const format = round(page, 1).getByLabel('How it is held');
  await expect(format.locator('option')).toHaveText(['Video call', 'Phone', 'In person']);
  await expect(round(page, 1).getByLabel('Name')).not.toHaveAttribute('placeholder', /./);
  await expect(round(page, 1).getByText('Left empty, it reads “Round 1”.')).toBeVisible();
  await expect(page.getByText('Has interviews, so it stays in this place')).toHaveCount(0);
  await expectAccessible(page);
});
