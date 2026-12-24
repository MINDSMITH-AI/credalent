import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { chooseFromMenu, expectAccessible, interviewMore } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P2-002, journey J3: the Interviews list, on AP's workspace "Demo" (seed.ts). Rows, tabs, actions and empty states
// are InterviewsList.test.tsx.
const AP = 'ap@example.com';

const row = (page: Page, candidate: string) => page.getByRole('row').filter({ hasText: candidate });

// AIV-P1-489 "Scorecards due match everywhere": the sidebar, the page's summary and "Waiting on you", and the desk, which
// shows the viewer's own (here they are all theirs).
test('Scenario: Scorecards due match on the sidebar and Interviews, and the desk shows the viewer’s own', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto('/app/interviews');
  const nav = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /^Interviews/ });
  const due = Number(/(\d+) scorecards? due/.exec((await nav.textContent()) ?? '')?.[1]);
  expect(due).toBeGreaterThan(0);
  await expect(page.locator('#content').getByText(new RegExp(`${due} scorecards? to fill in`))).toBeVisible();
  const waiting = page.getByRole('region', { name: 'Waiting on you', exact: true });
  await expect(waiting.getByRole('region', { name: 'Scorecards due' }).getByRole('listitem')).toHaveCount(due);
  await page.goto('/app');
  await expect(page.getByRole('link', { name: /^Complete the scorecard/ })).toHaveCount(due);
  await expectAccessible(page);
});

// AIV-P1-302: a workspace of Ayesha's own, so no other spec sees Arjun's seeded interview started. The refusals are
// modules/interviews interviews.test.ts and features/interviews startInterview.test.ts.
test('Scenario: "Start interview" opens the scorecard and the interview reads In progress', async ({ page }) => {
  const email = `ayesha+start-${Date.now()}@example.com`;
  await jobWithInterview(await approvedWorkspace(email, 'Start interviews'), {
    title: 'Senior AI Engineer',
    candidate: 'Arjun Menon',
  });
  // Not booked yet, so Schedule is the row's main action and "Start interview" is in its "More actions" menu (AIV-P1-694).
  const start = () => chooseFromMenu(page, interviewMore(page, 'Arjun Menon'), 'Start interview with Arjun Menon');
  await signIn(page, { email });
  await page.goto('/app/interviews?show=list');
  await expect(interviewMore(page, 'Arjun Menon')).toBeVisible();
  await start();
  await expect(page.getByRole('heading', { level: 1, name: 'Round 1 scorecard: Arjun Menon' })).toBeVisible();
  await page.goto('/app/interviews?show=list');
  await expect(row(page, 'Arjun Menon').getByRole('cell').nth(5)).toHaveText('In progress');
});
