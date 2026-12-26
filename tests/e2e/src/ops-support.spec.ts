import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db/client';
import { createSupport, createSupportConsole } from '@credalent/support/composition';
import { activeMemberAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA, syntheticUser } from './workspaces.ts';

// AIV-P2-187, AIV-P2-188: an operator takes a member's request from the one list and answers it. The member's own
// screens are AIV-P2-184's journey, so the request is made and read back through the module's contracts.

const withDb = async <T>(work: (db: Db) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.$client.end();
  }
};

test('Feature: One list of support requests: an operator takes a request and replies', async ({
  page,
  browser,
  baseURL,
}) => {
  const stamp = `${Date.now()}`;
  const company = `Gulf Talent Partners ${stamp}`;
  const title = `Cannot open any job ${stamp}`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(`layla.support.${stamp}@example.com`, company);

  await signInOperator(page, PIA);
  // Pia writes the request for the customer, so the spec needs no member screen.
  const request = await withDb(async (db) => {
    const team = createSupportConsole(db, createAudit(db), { isActiveMember: activeMemberAsSystem });
    const operatorId = await syntheticUser(db, PIA);
    return team.createForCustomer(operatorId, {
      requestKey: crypto.randomUUID(),
      workspaceId,
      memberUserId: creatorUserId,
      subject: 'broken',
      title,
      text: 'Synthetic: the jobs page stays empty.',
      stuck: 'stuck',
    });
  });

  await page.goto('/ops/support');
  await expect(page.getByRole('heading', { level: 1, name: 'Support' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toContainText(request.number);
  await expect(row).toContainText(company);
  await row.getByRole('button', { name: `Take it: ${request.number}` }).click();
  await expect(row).toContainText('You');
  await expectAccessible(page);

  await row.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(`/ops/support/${request.id}`);
  const answer = `Synthetic: try again now ${stamp}.`;
  await page.getByRole('textbox', { name: 'Your message' }).fill(answer);
  await page.getByRole('button', { name: 'Send, wait for them' }).click();
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText(answer);
  await expectAccessible(page);

  // Layla sees it: the reply is in what her own read returns, and the request is being worked on.
  const seen = await withDb(async (db) => {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    return workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      createSupport(workspaces, audit).get(ctx, request.id),
    );
  });
  expect(seen.request.status).toBe('working');
  expect(seen.messages.map((m) => m.text)).toContain(answer);

  // Only operators: anyone else is refused, and reads nothing.
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const member = await context.newPage();
  await signIn(member, { email: `omar.agency.${stamp}@example.com` });
  const refused = await member.goto(`/ops/support/${request.id}`);
  expect(refused?.status()).toBe(403);
  await expect(member.getByText(title)).toHaveCount(0);
  await context.close();
});
