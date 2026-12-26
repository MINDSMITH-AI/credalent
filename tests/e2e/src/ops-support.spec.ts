import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db/client';
import { createSupportConsole } from '@credalent/support/composition';
import { activeMemberAsSystem } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, PIA, syntheticUser } from './workspaces.ts';

// AIV-P2-187, AIV-P2-188: an operator takes a member's request from the one list and answers it. The answer
// reaches her bell and her request page. A known problem is answered through its preview, and marking it fixed reaches
// the member who follows it (AIV-P2-189). The operator then asks for access, and the workspace's admin approves it and
// ends it again (AIV-P5-060).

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
  // Two people and several screens in one journey: past the default 30 s on a cold server.
  test.slow();
  const stamp = `${Date.now()}`;
  const company = `Gulf Talent Partners ${stamp}`;
  const title = `Cannot open any job ${stamp}`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(`layla.support.${stamp}@example.com`, company);

  await signInOperator(page, PIA);
  // Pia writes the request for the customer, so the spec needs no member screen.
  const request = await withDb(async (db) => {
    const team = createSupportConsole(db, createAudit(db), {
      isActiveMember: activeMemberAsSystem,
      onCandidateReply: async () => {},
    });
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

  // AIV-P2-189: the request joins a known problem, answered for everyone after a preview.
  const problem = `Emails are slow ${stamp}`;
  const known = `Synthetic: emails are slow this morning ${stamp}. We are on it.`;
  await page.goto('/ops/support');
  const create = page.getByRole('button', { name: 'New problem' });
  await hydrated(create);
  await create.click();
  const form = page.getByRole('dialog', { name: 'New known problem' });
  await form.getByRole('textbox', { name: 'Name the problem' }).fill(problem);
  await form.getByRole('textbox', { name: 'What members read' }).fill(known);
  await form.getByRole('button', { name: 'Open the problem' }).click();
  await expect(page.getByText('The problem is open. Members see it on Help.')).toBeVisible();

  await page.goto(`/ops/support/${request.id}`);
  const choice = page.getByRole('combobox', { name: 'Choose a problem' });
  await hydrated(choice);
  await choice.click();
  await page.getByRole('option', { name: problem }).click();
  await page.getByRole('button', { name: 'Add to the problem' }).click();
  await page.getByRole('link', { name: 'Answer all 1' }).click();
  const all = `Synthetic: all on their way ${stamp}.`;
  const box = page.getByRole('textbox', { name: 'Your answer' });
  await hydrated(box);
  await box.fill(all);
  await page.getByRole('button', { name: 'Answer all 1' }).click();
  const preview = page.getByRole('dialog', { name: 'Answer 1 request?' });
  await expect(preview).toContainText(request.number);
  await expect(preview).toContainText(all);
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Send to 1' }).click();
  await expect(page.getByText('1 request answered.')).toBeVisible();

  // Layla hears of it in her bell, and reading it settles the bell (AIV-P2-186).
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const member = await context.newPage();
  await signIn(member, { email: `layla.support.${stamp}@example.com` });
  const bell = member.getByRole('button', { name: 'Notifications, 1 thing needs you' });
  await hydrated(bell);
  const panel = member.getByRole('dialog', { name: 'Notifications' });
  await bell.click();
  await expect(panel).toContainText('Support replied to you');
  await panel.getByRole('link', { name: /Read it/ }).click();
  await expect(member).toHaveURL(`/app/help/${request.id}`);
  await expect(member.locator('#content')).toContainText(answer);
  await member.reload();
  const quiet = member.getByRole('button', { name: 'Notifications', exact: true });
  await hydrated(quiet);
  await quiet.click();
  await expect(panel).toContainText('Done');

  // She follows the problem from Help, Pia marks it fixed, and the bell tells her once.
  await member.goto('/app/help');
  const follow = member.getByRole('button', { name: 'Tell me when it is fixed' });
  await hydrated(follow);
  await follow.click();
  await expect(member.getByRole('button', { name: 'We will tell you' })).toBeVisible();
  const fix = page.getByRole('button', { name: 'Mark as fixed' });
  await fix.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as fixed' }).click();
  await expect(page.getByText('Fixed', { exact: true })).toBeVisible();
  await member.reload();
  await expect(member.getByText(known)).toHaveCount(0);
  const told = member.getByRole('button', { name: /^Notifications/ });
  await hydrated(told);
  await told.click();
  await expect(panel).toContainText('A problem you follow is fixed');

  // AIV-P5-060: Pia asks from the request, Layla (the workspace's admin) approves there, and ends it.
  await page.goto(`/ops/support/${request.id}`);
  const reason = page.getByRole('textbox', { name: 'Reason shown to the workspace admin' });
  await hydrated(reason);
  await reason.fill(`Synthetic: looking at ${request.number}.`);
  await page.getByRole('button', { name: 'Ask for 24 hours of access' }).click();
  await expect(page.getByText(/Access starts only if they approve/)).toBeVisible();

  await member.goto(`/app/help/${request.id}`);
  const allow = member.getByRole('button', { name: 'Approve for 24 hours' });
  await hydrated(allow);
  await allow.click();
  const confirm = member.getByRole('dialog', { name: 'Approve for 24 hours?' });
  await expect(confirm).toContainText('read-only access to the setup');
  await expectAccessible(member);
  await confirm.getByRole('button', { name: 'Approve', exact: true }).click();
  const banner = member.locator('#content').getByText(/allowed Credalent support/);
  await expect(banner).toBeVisible();
  // AIV-P5-083: and Pia, whose request it was, reads the setup under it.
  await page.reload();
  await page.getByRole('link', { name: 'Open the setup' }).click();
  await expect(page.getByRole('table', { name: 'Settings' })).toContainText('Workspace name');
  await member.getByRole('button', { name: 'End access now' }).click();
  await member.getByRole('dialog').getByRole('button', { name: 'End access', exact: true }).click();
  await expect(banner).toHaveCount(0);

  // Only operators: anyone else is refused, and reads nothing.
  await context.clearCookies();
  await signIn(member, { email: `omar.agency.${stamp}@example.com` });
  const refused = await member.goto(`/ops/support/${request.id}`);
  expect(refused?.status()).toBe(403);
  await expect(member.getByText(title)).toHaveCount(0);
  const problemPage = await member.goto(`/ops/support/problems/${crypto.randomUUID()}`);
  expect(problemPage?.status()).toBe(403);
  await context.close();
});
