import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createRoleRequests } from '@credalent/ops/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P5-016: a role request sent from the website is worked through in /ops/requests. The list, its empty and error
// states and the note's length are component tests (RoleRequests.test.tsx); storing, the audit and the retention job
// are tests/integration/src/ops-role-requests.test.ts. Synthetic visitor; each run names its own jobs, since the
// platform-wide list keeps earlier runs' requests.

test('Feature: Role-family requests inbox: handle one, decline one; a recruiter is refused', async ({
  page,
  browser,
  baseURL,
}) => {
  const stamp = `${Date.now()}`;
  const role = `Actuarial analyst ${stamp}`;
  const other = `Stunt rigger ${stamp}`;
  const email = `nadia+${stamp}@example.com`;

  // Scenario: A website request appears in the inbox.
  const visitor = await browser.newPage({ baseURL: baseURL ?? '' });
  await visitor.goto('/');
  const button = visitor.getByRole('button', { name: 'Tell us the role you need' });
  await hydrated(button);
  await button.click();
  const form = visitor.getByRole('dialog', { name: 'Tell us the role you need' });
  await form.getByLabel('Your name').fill('Nadia Rahman');
  await form.getByLabel('Work email').fill(email);
  await form.getByLabel('Job').fill(role);
  await form.getByRole('button', { name: 'Send' }).click();
  await expect(form.getByText('Thanks. We will reply within two working days.')).toBeVisible();
  await visitor.close();
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await createRoleRequests(db, createAudit(db), () => new Date()).store({
      name: 'Nadia Rahman',
      email,
      role: other,
      note: null,
    });
  } finally {
    await db.$client.end();
  }

  await signInOperator(page, PIA);
  await page.goto('/ops/requests');
  await expect(page.getByRole('heading', { level: 1, name: 'Job requests' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Job requests from the website' });
  // Open requests are the longest waiting first, so this run's are on the last page (a page past the end shows it).
  const showOpen = () => page.goto('/ops/requests?page=10000');
  await showOpen();
  await expect(table.getByRole('row').filter({ hasText: role })).toContainText(email);
  await expectAccessible(page);

  // Scenario: Marking a request handled.
  const handle = page.getByRole('button', { name: `Mark handled: ${role} from ${email}` });
  await hydrated(handle);
  await handle.click();
  await expect(page.getByText('Marked as handled.')).toBeVisible();
  await expect(handle).toHaveCount(0);

  // Scenario: Declining needs a note.
  await showOpen();
  const decline = page.getByRole('button', { name: `Decline: ${other} from ${email}` });
  await hydrated(decline);
  await decline.click();
  const dialog = page.getByRole('dialog', { name: `Decline the request for ${other}?` });
  const confirm = dialog.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Note' }).fill('Not a role family we can judge on evidence yet');
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(decline).toHaveCount(0);

  await page.goto('/ops/requests?filter=handled');
  await expect(table.getByRole('row').filter({ hasText: role })).toContainText(email);
  await page.goto('/ops/requests?filter=declined');
  await expect(table.getByRole('row').filter({ hasText: other })).toContainText(email);
  await page.goto('/ops/audit');
  await expect(page.getByRole('table').getByText('Job request declined').first()).toBeVisible();

  // Scenario: Non-operators are refused.
  const recruiter = `alex.requests+${stamp}@example.com`;
  await approvedWorkspace(recruiter, `Sample Recruiting ${stamp}`);
  const alex = await (await browser.newContext({ baseURL: baseURL ?? '' })).newPage();
  await signIn(alex, { email: recruiter });
  await alex.waitForURL((url) => !url.pathname.includes('sign-in'));
  expect((await alex.goto('/ops/requests'))?.status()).toBe(403);
  await alex.context().close();
});
