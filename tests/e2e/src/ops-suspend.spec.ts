import { expect, test, type Browser, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA, secondPersonAgrees } from './workspaces.ts';

// AIV-P2-037 (ADR-012): Pia Platform suspends and reactivates a workspace; its admin can open nothing in it.
// AIV-P2-200 (ADR-029 point 8): the suspension is only asked for until Theo Platform, a second Owner, agrees. Each
// run's admin gets a new workspace that Pia approved (the Omar Agency persona, as a fresh synthetic address;
// approvedWorkspace in workspaces.ts), so the seeded "Gulf Talent Partners", which other specs read in parallel, stays
// active. What a suspension refuses on the server (actions, files, API keys, the connector) is proven and
// mutation-checked in tests/integration/src/workspace-lockout.test.ts; the worker's part is not built yet. Synthetic
// people only.

const PAUSED = 'This workspace is paused by Credalent.';
const PREVIEW = 'Members cannot sign in. Published jobs come off the candidate site.';

/** A new workspace and its admin, signed in, in a browser context of their own. */
async function newWorkspace(browser: Browser, baseURL: string) {
  const stamp = `${Date.now()}`;
  const name = `Harbour Talent ${stamp}`;
  const email = `omar.agency+suspend-${stamp}@example.com`;
  await approvedWorkspace(email, name);
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, { email });
  await expect(page).toHaveURL(/\/app$/);
  return { page, name, close: () => context.close() };
}

async function openInConsole(page: Page, name: string) {
  await signIn(page, { email: PIA });
  await page.goto('/ops/workspaces');
  const search = page.getByRole('searchbox', { name: 'Search by workspace name' });
  await search.fill(name);
  await search.press('Enter');
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** The operator actions history: the list that holds the reasons. */
const history = (page: Page) =>
  page.getByRole('list').filter({ hasText: 'Pilot ended on 30 Nov 2026' }).getByRole('listitem');
const suspendedEntry = (page: Page) => history(page).filter({ hasText: 'Pilot ended on 30 Nov 2026' });
const statusFact = (page: Page) => page.getByRole('term').filter({ hasText: 'Status' }).locator('+ dd');

test('Feature: Suspend and reactivate a workspace', async ({ browser, page, baseURL }) => {
  const member = await newWorkspace(browser, baseURL ?? '');
  await openInConsole(page, member.name);
  await expect(statusFact(page)).toHaveText('Active');

  // Scenario: Suspending needs a reason and a confirmation
  await page.getByRole('button', { name: 'Suspend workspace' }).click();
  const dialog = page.getByRole('dialog', { name: `Suspend ${member.name}?` });
  await expect(dialog).toContainText(PREVIEW);
  // Pia is an Owner, who may not suspend alone: the button says that it asks (AIV-P2-200).
  const confirm = dialog.getByRole('button', { name: 'Ask a second person to agree' });
  // Scenario: A suspension is applied and audited
  await dialog.getByRole('textbox', { name: /^Reason/ }).fill('Pilot ended on 30 Nov 2026');
  await confirm.click();
  await expect(dialog).toBeHidden();
  // Scenario: Ask, then agree (AIV-P2-200): Pia only asked, so the workspace stays active until Theo agrees.
  await expect(page.getByRole('status').filter({ hasText: 'Waiting for a second person.' })).toBeVisible();
  await expect(statusFact(page)).toHaveText('Active');
  await secondPersonAgrees(browser, baseURL ?? '', `Suspend the workspace ${member.name}`);
  await page.reload();
  await expect(statusFact(page)).toHaveText('Suspended');
  await expect(suspendedEntry(page)).toHaveText(
    /^Suspended on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(Gulf time\): Pilot ended on 30 Nov 2026$/,
  );

  // Scenario: Members of a suspended workspace cannot sign in: the paused page, with the reason, on a page's address.
  await member.page.goto('/app/jobs');
  await expect(member.page.getByRole('heading', { level: 1, name: PAUSED })).toBeVisible();
  await expect(member.page.getByText('Reason: Pilot ended on 30 Nov 2026')).toBeVisible();
  await expect(member.page.getByRole('navigation')).toHaveCount(0);
  await expectAccessible(member.page);
  // A page whose title is read before it renders says the same, however the address is opened.
  await member.page.goto(`/app/candidates/${crypto.randomUUID()}`);
  await expect(member.page.getByRole('heading', { level: 1, name: PAUSED })).toBeVisible();
  await expect(member.page.getByText('Reason: Pilot ended on 30 Nov 2026')).toBeVisible();

  // Scenario: Reactivating
  await page.getByRole('button', { name: 'Reactivate' }).click();
  const again = page.getByRole('dialog', { name: `Reactivate ${member.name}?` });
  await again.getByRole('textbox', { name: /^Reason/ }).fill('Pilot extended to 31 Dec 2026');
  await again.getByRole('button', { name: 'Confirm' }).click();
  await expect(again).toBeHidden();
  await expect(statusFact(page)).toHaveText('Active');
  await expect(history(page)).toHaveText([
    /^Approved on \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(Gulf time\)$/,
    /^Suspended on .*: Pilot ended on 30 Nov 2026$/,
    /^Reactivated on .*: Pilot extended to 31 Dec 2026$/,
  ]);
  const reopened = await member.page.goto('/app/jobs/new');
  expect(reopened?.status()).toBe(200);
  await expect(member.page.getByRole('heading', { name: PAUSED })).toHaveCount(0);
  await member.close();
});
