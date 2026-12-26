import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db/client';
import { createIdentity } from '@credalent/identity/composition';
import { createSupportConsole } from '@credalent/support/composition';
import { activeMemberAsSystem } from '@credalent/workspaces/composition';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-185, AIV-P2-186, the J4 journey: a recruiter asks for help, sees it listed, reads the team's answer, says it is
// solved and rates it. The team answers through the support console's contract; its screens are AIV-P2-188. The fields
// and states are help.test.tsx; who may read is tests/integration/src/support.test.ts. Synthetic cast only.
let email: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  email = `layla+help-${stamp}@example.com`;
  await approvedWorkspace(email, `Meridian Talent help ${stamp}`);
});

/** Rania of the support team takes the request, writes a note, then answers and marks it fixed. */
async function answer(requestId: string) {
  const db: Db = createDb(databaseUrl, { max: 2 });
  try {
    const rania = await createIdentity(db, { trustedIssuer: 'e2e-seed' }).upsertUserFromIdToken({
      issuer: 'e2e-seed',
      subject: 'rania.support@example.com',
      email: 'rania.support@example.com',
      emailVerified: true,
      displayName: 'Rania Khalil',
    });
    const team = createSupportConsole(db, createAudit(db), {
      isActiveMember: activeMemberAsSystem,
      onCandidateReply: async () => {},
    });
    await team.takeRequest(rania.id, requestId);
    await team.noteAsTeam(rania.id, requestId, { key: crypto.randomUUID(), text: 'Synthetic internal note.' });
    await team.replyAsTeam(rania.id, requestId, {
      key: crypto.randomUUID(),
      text: 'Synthetic: the emails are on their way. Please check.',
      solve: true,
    });
  } finally {
    await db.$client.end();
  }
}

test('Scenario: Ask for help, read the answer, say it is solved and rate it', async ({ page }) => {
  await signIn(page, { email, name: 'Layla Haddad' });
  await page.goto('/app/jobs?q=Sara');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Help and support' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'How can we help, Layla?' })).toBeVisible();
  await expect(page.getByText('You have not sent a request yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Ask us' }).click();
  await hydrated(page.getByRole('button', { name: 'Send request' }));
  // The page she came from, without its query string.
  await expect(page.getByRole('definition').filter({ hasText: /^\/app\/jobs$/ })).toBeVisible();
  await page.getByLabel('In a few words').fill('Evidence request emails came back');
  await page.getByLabel('What happened?').fill('Synthetic: ten emails came back this morning.');
  await page.getByRole('radio', { name: /Yes, but it is slow/ }).check();
  await page.getByRole('button', { name: 'Send request' }).click();

  await expect(page).toHaveURL(/\/app\/help\/[0-9a-f-]{36}$/);
  const address = page.url();
  const sent = await page.getByText(/^CR-\d+, sent /).textContent();
  const number = sent?.split(',')[0] ?? '';
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Help and support' }).click();
  await expect(page.getByRole('row').filter({ hasText: number })).toContainText('Received');

  await answer(address.slice(address.lastIndexOf('/') + 1));
  await page.getByRole('link', { name: `Open ${number}` }).click();
  await expect(page.getByText('Synthetic: the emails are on their way. Please check.')).toBeVisible();
  await expect(page.getByText(/Rania K, Credalent support,/)).toBeVisible();
  // A team note is in neither the page nor what the server sent with it.
  expect(await (await page.request.get(address)).text()).not.toContain('internal note');
  await expect(page.getByRole('listitem').filter({ hasText: 'Fixed' })).toHaveAttribute('aria-current', 'step');
  await expectAccessible(page);

  await hydrated(page.getByRole('button', { name: 'Yes, thank you' }));
  await page.getByRole('button', { name: 'Yes, thank you' }).click();
  await expect(page.getByLabel('Your reply')).toHaveCount(0);
  await page.getByRole('button', { name: 'Great' }).click();
  await expect(page.getByText('Thank you for telling us.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Help and support' }).click();
  await expect(page.getByRole('row').filter({ hasText: number })).toContainText('Closed');
});
