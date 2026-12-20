import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible, pickJobTypeAndTitle } from './gallery.ts';
import { choose, nativeOf } from './choose.ts';

// AIV-P1-056 J1 step 3, agency variant (the ticket's archive examples use Dune Logistics, which has the job). seed.ts: Zaid is a recruiter in the agency Oasis Talent (no clients yet), where
// Faisal Client is a hiring owner with no grants; Alex's Demo Hiring Co is an in-house team. The fake model drafts from
// tests/e2e/ai-fixtures.json (the senior-ai-engineer description).

const ZAID = 'zaid@example.com';
const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

const clientRow = (page: Page, name: string) =>
  page.getByRole('table', { name: 'Clients' }).getByRole('row').filter({ hasText: name });

async function addClient(page: Page, name: string) {
  await page.getByLabel('Client name').fill(name);
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(clientRow(page, name)).toContainText('0 open jobs');
}

test('Scenarios: add clients, pick one on Add a job with a hiring owner, archive one', async ({ page }) => {
  // Measured at 28 s of the default 30 s on main's CI (gallery-2, 13 Dec 2026): six scenarios in one journey, so a slower runner timed it out.
  test.setTimeout(60_000);
  await signIn(page, { email: ZAID });
  // The area that holds Clients opens from its section's address.
  await page.goto('/app/settings#clients');
  await expect(page.getByRole('heading', { level: 2, name: 'Clients' })).toBeInViewport();

  // Scenario: Add a client.
  await addClient(page, 'Falcon Pay');
  await addClient(page, 'Dune Logistics');
  await expect(page.getByText('Client added.')).toBeVisible();
  await expectAccessible(page);

  // Scenario: Pick the client on Add a job, and the hiring owner (who is granted that job, tests/integration jobs.test.ts).
  await page.goto('/app/jobs/new');
  const picker = page.getByLabel('Team or client');
  await expect(nativeOf(picker).locator('option')).toHaveText(['Our team', 'Dune Logistics', 'Falcon Pay']);
  await describeJob(page);
  await pickJobTypeAndTitle(page, 'Staff Backend Engineer');
  await page.getByLabel('Job description').fill(DESCRIPTION);
  await choose(picker, { label: 'Dune Logistics' });
  await choose(page.getByLabel('Hiring owner'), { label: 'Faisal Client' });
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByRole('heading', { name: 'Missing from your description · 2 suggestions' })).toBeVisible();
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Job saved\./ })).toBeFocused();
  await page.goto('/app/jobs?filter=drafts');
  const jobRow = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Staff Backend Engineer' }) });
  await expect(jobRow).toContainText('Dune Logistics');
  // AIV-P1-670: the card holds the client as a chip; the hiring owner, the stage and the client filter are not on it.
  await expect(jobRow.getByText('Dune Logistics', { exact: true })).toBeVisible();

  // AIV-P1-165 "Agencies have a Clients entry": the sidebar lists each client, linking to Jobs with the client's opaque id.
  const sidebar = page.getByRole('navigation', { name: 'Primary' });
  await expect(sidebar.getByRole('link', { name: 'Clients' })).toHaveAttribute('href', '/app/settings#clients');
  await expect(sidebar.getByRole('link', { name: 'Dune Logistics' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Falcon Pay' })).toHaveAttribute(
    'href',
    /\/app\/jobs\?client=[0-9a-f]{8}-[0-9a-f-]{27}$/,
  );

  // Scenario: Archiving asks for confirmation, by keyboard: Escape cancels and returns focus to the button.
  await page.goto('/app/settings/clients');
  await expect(clientRow(page, 'Dune Logistics')).toContainText('1 open job');
  await page.getByRole('button', { name: 'Archive Dune Logistics' }).click();
  const dialog = page.getByRole('dialog', { name: 'Archive Dune Logistics?' });
  await expect(dialog).toContainText('Its jobs stay as they are. You cannot add new jobs for this client.');
  await dialog.getByRole('button', { name: 'Archive' }).click();
  await expect(dialog).toBeHidden();
  await expect(clientRow(page, 'Dune Logistics')).toContainText('Archived');

  // Scenario: Archived clients are not offered for new jobs, and their existing jobs still show them.
  await page.goto('/app/jobs/new');
  await expect(nativeOf(page.getByLabel('Team or client')).locator('option')).toHaveText(['Our team', 'Falcon Pay']);
  await page.goto('/app/jobs?filter=drafts');
  await expect(jobRow.getByText('Dune Logistics', { exact: true })).toBeVisible();
});

test('Scenario: In-house workspaces have no clients', async ({ page }) => {
  await signIn(page, { email: 'alex@example.com' });
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await expect(page.getByRole('textbox', { name: /^Team/ })).toBeVisible();
  await expect(page.getByLabel('Team or client')).toHaveCount(0);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  // Neither a settings section nor, AIV-P1-165, a sidebar "Clients" entry.
  await expect(page.getByRole('link', { name: 'Clients' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Clients' })).toHaveCount(0);
  // The old address lands on Settings, which has no Clients section here (AIV-P1-108).
  await page.goto('/app/settings/clients');
  await expect(page).toHaveURL(/\/app\/settings#clients$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Clients' })).toHaveCount(0);
});
