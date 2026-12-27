import type { Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P2-096, journey J3: a recruiter plans a job's interview rounds and plans the next round of a held interview. A
// workspace of its own, one job with an approved rubric and one candidate whose Round 1 is completed. Workspace default
// rounds and the editor's states are the round-plan feature's tests; refusals are saveRoundPlan.test.ts,
// planNextRound.test.ts and tests/integration/src/interviews.test.ts.
let creator: string;
let jobId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+rounds-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Rounds ${stamp}`);
  ({ jobId } = await jobWithInterview(made, { title: 'Platform Engineer', candidate: 'Priya Nair Plan', held: true }));
});

/** A job's Interviews tabs by keyboard (AIV-P1-713): To schedule, Upcoming, Scorecards due, Completed; arrows move between them. */
const TABS = ['To schedule', 'Upcoming', 'Scorecards due', 'Completed'];
async function showTab(page: Page, to: 'To schedule' | 'Completed') {
  const checked = page.getByRole('radio', { name: /^(To schedule|Upcoming|Scorecards due|Completed)/, checked: true });
  await hydrated(checked);
  await checked.focus();
  const label =
    (await checked.getAttribute('aria-label')) ??
    (await checked.evaluate((el) => el.closest('label')?.textContent ?? ''));
  const steps = TABS.indexOf(to) - TABS.findIndex((tab) => label.startsWith(tab));
  for (let i = 0; i < Math.abs(steps); i++) await page.keyboard.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft');
  await expect(page.getByRole('radio', { name: new RegExp(`^${to}`) })).toBeChecked();
}

const round = (page: Page, n: number) =>
  page
    .getByRole('region', { name: 'Interview rounds' })
    .getByRole('listitem')
    .nth(n - 1);

test(`Scenario: Plan the job's rounds and the next round`, async ({ page }) => {
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/interviews`);

  // AIV-P1-292 Scenario: Interviews list first; the rounds read as one line with "Edit rounds". The job's one interview
  // is held, so it is on the Completed tab, which the list opens on with nothing ongoing (AIV-P1-321).
  await expect(page.getByRole('radio', { name: /^Completed/ })).toBeChecked();
  const list = page.getByRole('row').filter({ hasText: `Priya Nair Plan` });
  await expect(list).toBeVisible();
  const summary = page.getByText('3 rounds: Round 1, Round 2, Round 3', { exact: true });
  await expect(summary).toBeVisible();
  const editRounds = page.getByRole('button', { name: 'Edit rounds' });
  await expect(editRounds).toHaveAttribute('aria-expanded', 'false');
  const editor = page.getByRole('region', { name: 'Interview rounds' });
  await expect(editor).toBeHidden();
  await editRounds.click();

  // Scenario: A job with no plan of its own starts from three rounds on the candidate's evidence gaps.
  await expect(editor.getByRole('listitem')).toHaveCount(3);

  // Scenario: Name each round, choose how it is held and what it tests; a screen may test nothing.
  await expect(async () => {
    await round(page, 1).getByLabel('Name').fill('Phone screen');
    await expect(round(page, 1).getByLabel('Name')).toHaveValue('Phone screen', { timeout: 1000 });
  }).toPass();
  await choose(round(page, 1).getByLabel('How it is held'), 'Phone');
  await round(page, 1).getByRole('radio', { name: 'No competencies, the screening step only' }).check();
  await round(page, 2).getByLabel('Name').fill('Technical');
  await choose(round(page, 2).getByLabel('How it is held'), 'In person');
  await round(page, 2).getByRole('radio', { name: 'Competencies I choose' }).check();
  await round(page, 2).getByRole('checkbox', { name: 'Debugging' }).uncheck();
  await editor.getByRole('button', { name: 'Add a round' }).click();
  await expect(editor.getByRole('listitem')).toHaveCount(4);
  await round(page, 4).getByLabel('Name').fill('Panel');
  await round(page, 4).getByRole('button', { name: 'Move up, Round 4' }).click();
  await expect(round(page, 3).getByLabel('Name')).toHaveValue('Panel');
  // Round 1 already has an interview, so it stays in its place.
  await expect(round(page, 1).getByRole('button', { name: 'Remove Round 1' })).toBeDisabled();
  await expectAccessible(page);

  // Saving decides nothing and contacts nobody.
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Rounds saved.');
  await page.reload();
  await expect(page.getByText('4 rounds: Phone screen, Technical, Panel, Round 4', { exact: true })).toBeVisible();
  await hydrated(editRounds);
  await editRounds.click();
  await expect(round(page, 2).getByLabel('Name')).toHaveValue('Technical');
  await expect(round(page, 2).getByRole('checkbox', { name: 'System design' })).toBeChecked();
  await expect(round(page, 2).getByRole('checkbox', { name: 'Debugging' })).not.toBeChecked();

  // Scenario: Plan the next round of a held interview, from the job's plan; nobody is contacted. Still nothing
  // ongoing, so the reloaded list is on Completed.
  await expect(page.getByRole('radio', { name: /^Completed/ })).toBeChecked();
  const plan = page.getByRole('button', { name: `Plan Technical for Priya Nair Plan` });
  await plan.click();
  await showTab(page, 'To schedule');
  const row = page.getByRole('row').filter({ hasText: `Priya Nair Plan` });
  await expect(row.getByRole('cell').nth(1)).toHaveText('Technical');
  await expect(row.getByRole('cell').nth(4)).toHaveText('Not scheduled yet');
  await expect(row.getByRole('cell').nth(5)).toHaveText('System design');
  // Planned once: the held interview offers no second one.
  await showTab(page, 'Completed');
  await expect(plan).toHaveCount(0);
});
