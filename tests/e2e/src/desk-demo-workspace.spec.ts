import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { syntheticUser } from './workspaces.ts';

// AIV-P1-295, journey J1 step 2: an empty workspace's My desk points to the demo workspace. Per run (personas.md): Salma
// Pilot is admin of "Pilot Hiring Co", not flagged synthetic as a sign-up is not, with no job, and a recruiter in a
// synthetic "Meridian Talent" with the open job "Senior AI Engineer"; Basil Pilot has only his own empty workspace. Their
// own workspaces, so no other spec's desk changes. Each test starts Salma in "Pilot Hiring Co" with her Meridian
// membership active, so the spec reruns. The choice of workspace and the 403 are unit tests in apps/web features/desk and
// features/shell; the synthetic flag on PostgreSQL is in tests/integration workspaces.test.ts.
test.describe.configure({ mode: 'serial' });

const LINE = 'See a filled job in the demo workspace Meridian Talent';
const FORBIDDEN = 'You do not have access to this. Ask your workspace admin.';
const stamp = Date.now();
const salma = `salma.pilot+${stamp}@example.com`;
const basil = `basil.pilot+${stamp}@example.com`;
let salmaId: string;
let pilot: string;
let meridian: string;

const db = () => createDb(databaseUrl, { max: 1 });
const setMembership = async (status: 'active' | 'removed') => {
  const client = db();
  try {
    await withWorkspace(client, meridian, (tx) =>
      tx.execute(
        sql`update workspaces.member set status = ${status} where workspace_id = ${meridian} and user_id = ${salmaId}`,
      ),
    );
  } finally {
    await client.$client.end();
  }
};

test.beforeAll(async () => {
  const client = db();
  try {
    const audit = createAudit(client);
    const workspaces = createWorkspaces(client, audit);
    salmaId = await syntheticUser(client, salma);
    const workspace = (name: string, creatorUserId: string, synthetic: boolean) =>
      workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI and LLM engineering',
        synthetic,
        creatorUserId,
      });
    // The demo first, so the sign-up workspace is her active one, as for a pilot recruiter who just signed up.
    const owner = await syntheticUser(client, `meridian.admin+${stamp}@example.com`);
    meridian = (await workspace('Meridian Talent', owner, true)).id;
    await workspaces.withWorkspace({ userId: owner }, meridian, async (ctx) => {
      await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${meridian}, ${salmaId}, 'recruiter', 'active')`);
      await createJobs(workspaces, audit).createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic demo job.',
        synthetic: true,
      });
    });
    pilot = (await workspace('Pilot Hiring Co', salmaId, false)).id;
    await workspace('Basil Hiring Co', await syntheticUser(client, basil), false);
  } finally {
    await client.$client.end();
  }
});

/** The `workspace.switched` rows in Meridian Talent since `since`, and Salma's raw active-workspace pointer. */
const afterSwitch = async (since: Date) => {
  const client = db();
  try {
    const switched = await withWorkspace(client, meridian, (tx) =>
      tx.execute<{ actor: string; via: string }>(
        sql`select actor_id as actor, after->>'via' as via from audit.entry
          where action = 'workspace.switched' and workspace_id = ${meridian} and occurred_at >= ${since.toISOString()}`,
      ),
    );
    // Raw, not activeWorkspace(): that read would move a pointer left on a workspace she was removed from.
    const [pointer] = await client.execute<{ id: string }>(
      sql`select workspace_id as id from workspaces.active_workspace where user_id = ${salmaId}`,
    );
    return { switched: switched.map((e) => ({ ...e })), pointer: pointer?.id };
  } finally {
    await client.$client.end();
  }
};

test.beforeEach(async () => {
  await setMembership('active');
  const client = db();
  try {
    await createWorkspaces(client, createAudit(client)).switchWorkspace({ userId: salmaId }, pilot);
  } finally {
    await client.$client.end();
  }
});

const openDesk = async (page: Page, email: string) => {
  await signIn(page, { email });
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();
  await expect(page.getByText('No open jobs yet.')).toBeVisible();
};
const workspaceShown = (page: Page, name: string) =>
  expect(page.getByRole('button', { name: `Switch workspace: ${name}` })).toBeVisible();

test('Scenario: An empty workspace points to the demo workspace; axe in light and dark', async ({ page }) => {
  await openDesk(page, salma);
  await expect(page.getByRole('button', { name: LINE })).toBeVisible();
  // Nothing switches until she chooses the line.
  await workspaceShown(page, 'Pilot Hiring Co');
  await expectAccessibleInBothThemes(page);
});

test('Scenario: Choosing the line switches to the demo workspace through the existing switch', async ({ page }) => {
  await openDesk(page, salma);
  const before = new Date();
  await page.getByRole('button', { name: LINE }).click();
  await workspaceShown(page, 'Meridian Talent');
  await expect(page.getByRole('heading', { level: 3, name: 'Senior AI Engineer' })).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  expect(await afterSwitch(before)).toEqual({ switched: [{ actor: salmaId, via: 'app' }], pointer: meridian });
  // Nothing about either workspace in browser storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/Meridian|Pilot Hiring|[0-9a-f]{8}-[0-9a-f]{4}-/i);
});

// SAFETY: mutation check: removed the membership re-check in modules/workspaces switchWorkspace -> this test failed (pointer moved to Meridian Talent, one workspace.switched row)
test('Scenario: The switch is re-checked on the server', async ({ page }) => {
  await openDesk(page, salma);
  const line = page.getByRole('button', { name: LINE });
  await expect(line).toBeVisible();
  await setMembership('removed');
  const before = new Date();
  const action = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/app'));
  await line.click();
  const response = await action;
  // The module refused: the pointer stayed on Pilot Hiring Co, nothing was audited, and the action sent her to the 403
  // page by a path that names no workspace.
  expect(await afterSwitch(before)).toEqual({ switched: [], pointer: pilot });
  expect(response.headers()['x-action-redirect']).toBe('/no-access;push');
  await expect(page).toHaveURL(/\/no-access$/);
  await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
  await expect(page.getByText(FORBIDDEN)).toBeVisible();
  // The page it landed on answers 403, and the address bar and browser storage name neither workspace.
  expect((await page.reload())?.status()).toBe(403);
  await expect(page.getByText(FORBIDDEN)).toBeVisible();
  expect(page.url()).not.toMatch(/Meridian|Pilot|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/Meridian|Pilot Hiring|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  await expectAccessibleInBothThemes(page);
  await page.goto('/app');
  // Still in Pilot Hiring Co, now her only workspace, so the top bar names it without a switcher.
  await expect(page.getByRole('banner').getByText('Pilot Hiring Co', { exact: true })).toBeVisible();
  // Her membership is gone: the desk names no other workspace.
  await expect(page.getByText('No open jobs yet.')).toBeVisible();
  await expect(page.getByText('See a filled job in the demo workspace')).toHaveCount(0);
  await expect(page.getByText('Meridian Talent')).toHaveCount(0);
});

test('Scenario: The line works from the keyboard', async ({ page }) => {
  await openDesk(page, salma);
  const line = page.getByRole('button', { name: LINE });
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(line).toBeFocused({ timeout: 100 });
  }).toPass();
  await expect(line).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await workspaceShown(page, 'Meridian Talent');
  await expect(page.getByRole('heading', { level: 3, name: 'Senior AI Engineer' })).toBeVisible();
});

test('Scenario Outline: Nothing is shown to a user who is not a member of any synthetic workspace', async ({
  page,
}) => {
  await openDesk(page, basil);
  await expect(page.getByText('See a filled job in the demo workspace')).toHaveCount(0);
  await expect(page.getByText('Meridian Talent')).toHaveCount(0);
});
