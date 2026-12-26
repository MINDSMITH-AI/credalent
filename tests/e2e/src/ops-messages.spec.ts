import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createMessageSweep } from '@credalent/notifications/composition';
import { createWorkspaceDirectory, membersByRoleAsSystem } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P2-190: an operator writes a message to one workspace's admins, sees it first, sends it, and the admin finds it
// on the bell. The run has no worker, so the spec makes the worker's one pass itself.

const sweep = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await createMessageSweep({
      db,
      reads: {
        workspaceIds: async () => (await createWorkspaceDirectory(db).listStatuses()).map((w) => w.id),
        inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, work),
        members: membersByRoleAsSystem,
        problemWorkspaces: async () => [],
      },
    })();
  } finally {
    await db.$client.end();
  }
};

test('Feature: A message from Credalent: an operator sends it and a member finds it', async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow();
  const stamp = `${Date.now()}`;
  const company = `Gulf Talent Partners ${stamp}`;
  const email = `layla.messages.${stamp}@example.com`;
  const title = `Interviews move on Sunday ${stamp}`;
  await approvedWorkspace(email, company);

  await signInOperator(page, PIA);
  await page.goto('/ops/notifications/new');
  const admins = page.getByRole('checkbox', { name: /^Workspace admins/ });
  await hydrated(admins);
  await admins.check();
  await choose(page.getByRole('combobox', { name: 'Workspaces' }), 'chosen');
  const workspace = page.getByRole('checkbox', { name: company });
  while (!(await workspace.isVisible())) await page.getByRole('button', { name: 'Next' }).click();
  await workspace.check();
  await page.getByRole('textbox', { name: 'Title' }).fill(title);
  await page.getByRole('textbox', { name: 'One or two sentences' }).fill('Synthetic: they are on a new page.');
  await page.getByRole('textbox', { name: 'Button' }).fill('Open interviews');
  await expect(page.getByRole('region', { name: 'Bell' })).toContainText(title);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Send now' }).click();
  const preview = page.getByRole('dialog', { name: 'Send this now?' });
  await expect(preview).toContainText('1 person');
  await preview.getByRole('button', { name: 'Send now' }).click();
  await expect(page).toHaveURL('/ops/notifications');
  await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();

  await sweep();
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const member = await context.newPage();
  await signIn(member, { email });
  const bell = member.getByRole('button', { name: /^Notifications/ });
  await hydrated(bell);
  await bell.click();
  await expect(member.getByRole('dialog', { name: 'Notifications' })).toContainText(title);
  await context.close();
});
