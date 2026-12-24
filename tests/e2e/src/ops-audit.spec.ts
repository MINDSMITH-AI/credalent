import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P2-054 (ADR-012 point 8): the platform audit log at /ops/audit. Other specs write to the same log in parallel, so
// each test makes its own workspace (Pia Platform approves it) and filters by its opaque id: only this test's entries.
// The mock tenant names the operators "pia.platform" and "theo.platform". Synthetic people only (personas.md). Paging is
// tests/integration/src/platform-audit-read.test.ts; the table, filters and empty state are AuditLog.test.tsx.

const THEO = 'theo.platform@example.com';

/** A new workspace that Pia approved, and its opaque id as Theo finds it on /ops/workspaces (no visit recorded). */
async function auditedWorkspace(page: Page, stamp: string) {
  const name = `Audit Trail ${stamp}`;
  await approvedWorkspace(`omar.agency+audit-${stamp}@example.com`, name);
  await signIn(page, { email: THEO });
  await page.goto('/ops/workspaces');
  const search = page.getByRole('searchbox', { name: 'Search by workspace name' });
  await search.fill(name);
  await search.press('Enter');
  const href = await page.getByRole('link', { name, exact: true }).getAttribute('href');
  const id = href?.split('/').at(-1) ?? '';
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return { name, id };
}

const rows = (page: Page) => page.getByRole('table', { name: 'Platform audit log' }).locator('tbody tr');
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test('Feature: Platform audit log viewer: newest first, filters, link to the workspace', async ({ page }) => {
  const workspace = await auditedWorkspace(page, `${Date.now()}`);
  const urls: string[] = [];
  page.on('request', (request) => urls.push(decodeURIComponent(request.url())));
  // Theo opens the workspace: the log's newest entry for it.
  await page.goto(`/ops/workspaces/${workspace.id}`);
  await expect(page.getByRole('heading', { level: 1, name: workspace.name })).toBeVisible();

  await page.goto('/ops');
  await page.getByRole('navigation', { name: 'Operations' }).getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible();

  // Scenario: The log lists entries newest first (this workspace's entries, by its target id)
  const apply = () => page.getByRole('button', { name: 'Apply filters' }).click();
  await page.getByLabel('Record', { exact: true }).fill(workspace.id);
  await apply();
  await expect(page).toHaveURL(`/ops/audit?target=${workspace.id}`);
  await expect(rows(page)).toHaveCount(2);
  // A row names the workspace by the start of its id; the whole id is behind the row's arrow (AIV-P1-728).
  const link = `Workspace #${workspace.id.slice(0, 8).toUpperCase()}`;
  // The operator cell starts with the avatar's initials.
  await expect(rows(page).nth(0).getByRole('cell').nth(1)).toHaveText(/theo\.platform$/);
  await expect(rows(page).nth(0).getByRole('cell').nth(2)).toHaveText('Workspace opened');
  await expect(rows(page).nth(1).getByRole('cell').nth(1)).toHaveText(/pia\.platform$/);
  await expect(rows(page).nth(1).getByRole('cell').nth(2)).toHaveText('Approved');
  await expectAccessible(page);

  // Scenario Outline: Filters narrow the list: operator, as her opaque id (Scenario: No personal data in URLs)
  await choose(page.getByLabel('Operator'), { label: 'pia.platform' });
  await apply();
  await expect(rows(page)).toHaveCount(1);
  expect(Object.keys(params(page))).toEqual(['actor', 'target']);
  expect(params(page)['actor']).toMatch(/^[0-9a-f-]{36}$/);

  // The target links to the workspace.
  await rows(page).getByRole('link', { name: link }).click();
  await expect(page.getByRole('heading', { level: 1, name: workspace.name })).toBeVisible();

  expect(urls.filter((url) => /(pia|theo)\.platform|example\.com/i.test(url))).toEqual([]);
});
