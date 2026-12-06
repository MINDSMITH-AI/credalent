import { createHash } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, type Page, type Response } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn, test } from './auth.ts';

// AIV-P1-301: a client-invoked server action the server refuses shows the 403 page. A `<form action>` never renders
// what `forbidden()` throws, so the refusal redirects to /no-access (AIV-P1-298). Each test refuses the action by
// changing access after the page loaded, then checks the redirect, the page, that nothing changed and nothing was
// audited. Serial: one test changes Tariq's role and restores it in `finally`.
test.describe.configure({ mode: 'serial' });

const FORBIDDEN = 'You do not have access to this. Ask your workspace admin.';

const onDb = async <T>(fn: (db: ReturnType<typeof createDb>) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await fn(db);
  } finally {
    await db.$client.end();
  }
};
const userId = (email: string) =>
  onDb(async (db) => {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
    return user?.id ?? '';
  });
// The one the page shows: a reused database holds several of the seed's workspaces with the same name.
const activeWorkspace = (user: string) => onDb((db) => createWorkspaces(db, createAudit(db)).activeWorkspace(user));
const inWorkspace = <T>(
  workspaceId: string,
  run: (tx: Parameters<Parameters<typeof withWorkspace>[2]>[0]) => Promise<T>,
) => onDb((db) => withWorkspace(db, workspaceId, run));
const auditCount = (workspaceId: string, action: string, actor: string, since: Date) =>
  inWorkspace(workspaceId, async (tx) => {
    const [row] = await tx.execute<{ n: number }>(
      sql`select count(*)::int as n from audit.entry where action = ${action} and workspace_id = ${workspaceId}
        and actor_id = ${actor} and occurred_at >= ${since.toISOString()}`,
    );
    return row?.n ?? 0;
  });

/** The refused action answered with a redirect to /no-access, and that page is the 403 page, naming nothing. */
async function expectNoAccess(page: Page, action: Promise<Response>) {
  expect((await (await action).allHeaders())['x-action-redirect']).toBe('/no-access;push');
  await expect(page).toHaveURL(/\/no-access$/);
  await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
  await expect(page.getByText(FORBIDDEN)).toBeVisible();
  expect((await page.reload())?.status()).toBe(403);
  expect(page.url()).not.toMatch(/[?&]|[0-9a-f]{8}-[0-9a-f]{4}-/);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  await expectAccessibleInBothThemes(page);
}
const posted = (page: Page) =>
  page.waitForResponse((r) => r.request().method() === 'POST' && 'next-action' in r.request().headers());

// Members: Tariq, admin of "Harbour Talent" (invite-members.spec.ts), is made a recruiter after the page loaded.
for (const control of ['Send invitation', 'Change role'] as const)
  test(`Scenario: "${control}" by an admin whose role changed shows the 403 page`, async ({ page }) => {
    const email = `refused+${Date.now()}@example.com`;
    await signIn(page, { email: 'tariq.agency@example.com' });
    await page.goto('/app/settings/members');
    await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeVisible();
    const tariq = await userId('tariq.agency@example.com');
    const harbour = (await activeWorkspace(tariq)) ?? '';
    const rami = await userId('rami@example.com');
    const setRole = (role: 'admin' | 'recruiter') =>
      inWorkspace(harbour, (tx) =>
        tx.execute(
          sql`update workspaces.member set role = ${role} where workspace_id = ${harbour} and user_id = ${tariq}`,
        ),
      );
    const roleOfRami = () =>
      inWorkspace(harbour, async (tx) => {
        const [row] = await tx.execute<{ role: string }>(
          sql`select role from workspaces.member where workspace_id = ${harbour} and user_id = ${rami}`,
        );
        return row?.role;
      });
    const before = await roleOfRami();
    const ramiRow = page.getByRole('row', { name: /rami@example\.com/ });
    const since = new Date();
    try {
      if (control === 'Send invitation') {
        await page.getByLabel('Email').fill(email);
        await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Recruiter' });
      } else await ramiRow.getByLabel('Role for rami@example.com').selectOption({ label: 'Recruiter' });
      await setRole('recruiter');
      const action = posted(page);
      await (control === 'Change role' ? ramiRow : page).getByRole('button', { name: control }).click();
      await expectNoAccess(page, action);
      // SAFETY: mutation check: skipped the module's member.invite authorisation -> the test failed (no redirect: the invitation was stored)
      const invited = await inWorkspace(harbour, async (tx) => {
        const [row] = await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from workspaces.invitation where workspace_id = ${harbour} and email = ${email}`,
        );
        return row?.n;
      });
      expect({
        invited,
        role: await roleOfRami(),
        audited:
          (await auditCount(harbour, 'member.invited', tariq, since)) +
          (await auditCount(harbour, 'member.role_changed', tariq, since)),
      }).toEqual({ invited: 0, role: before, audited: 0 });
    } finally {
      await setRole('admin');
    }
  });

// Create workspace: Nadia creates "Nadia Hiring" in another tab after this page loaded.
test('Scenario: "Create your workspace" after creating one in another tab shows the 403 page', async ({
  page,
  context,
}) => {
  const email = `nadia+refused-${Date.now()}@example.com`;
  await signIn(page, { email });
  await expect(page.getByRole('heading', { level: 1, name: 'Create your workspace' })).toBeVisible();
  const other = await context.newPage();
  await other.goto('/app');
  await other.getByLabel('Company').fill('Nadia Hiring');
  await other.getByRole('button', { name: 'Create your workspace' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
  await other.close();
  const nadia = await userId(email);
  const since = new Date();
  await page.getByLabel('Company').fill('Second Hiring');
  const action = posted(page);
  await page.getByRole('button', { name: 'Create your workspace' }).click();
  await expectNoAccess(page, action);
  const mine = await onDb((db) => createWorkspaces(db, createAudit(db)).listMyWorkspaces(nadia));
  expect(mine.map((w) => w.name)).toEqual(['Nadia Hiring']);
  expect(await auditCount(mine[0]?.id ?? '', 'workspace.created', nadia, since)).toBe(0);
});

// MCP consent: the posted request no longer passes the authorisation re-check (a redirect the client never registered).
const CLIENT_ID = 'https://client.credalent.example/oauth/metadata.json';
const CALLBACK = 'https://client.credalent.example/callback';
const authorize = (baseURL: string) =>
  `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK,
    code_challenge: createHash('sha256')
      .update('e2e-verifier-0123456789-abcdefghijklmnopqrstuvwxyz')
      .digest('base64url'),
    code_challenge_method: 'S256',
    resource: `${baseURL}/api/mcp`,
    state: 'state-e2e',
  })}`;

for (const [button, decision] of [
  ['Allow', 'allow'],
  ['Cancel', 'deny'],
] as const)
  test(`Scenario: "${button}" on a consent request that fails the re-check shows the 403 page`, async ({
    recruiter: page,
    baseURL,
  }) => {
    await page.goto(authorize(baseURL ?? ''));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Allow Test client to use Credalent as you?' }),
    ).toBeVisible();
    // The page's own hidden field, changed after it loaded: the server must check the posted request, not the page.
    await page
      .locator('form:has(button[name="decision"]) input[name="redirect_uri"]')
      .evaluate((input: HTMLInputElement) => (input.value = 'https://other.example/cb'));
    const reached: string[] = [];
    await page.route(/(client\.credalent|other)\.example\/.*/, (route) => {
      reached.push(route.request().url());
      return route.fulfill({ body: 'callback' });
    });
    const action = posted(page);
    await page.getByRole('button', { name: button, exact: true }).click();
    // SAFETY: mutation check: skipped the checkAuthorize re-check in decideConsent -> this test failed (the browser reached the callback)
    await expectNoAccess(page, action);
    expect({ decision, reached }).toEqual({ decision, reached: [] });
  });
