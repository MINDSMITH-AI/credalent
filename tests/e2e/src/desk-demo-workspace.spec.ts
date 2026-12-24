import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { syntheticUser } from './workspaces.ts';

// AIV-P1-295, journey J1 step 2: an empty workspace's My desk points to the demo workspace, and choosing the line
// switches to it, audited. Per run (personas.md): Salma Pilot is admin of "Pilot Hiring Co", not flagged synthetic as a
// sign-up is not, with no job, and a recruiter in a synthetic "Meridian Talent" with the open job "Senior AI Engineer".
// Each test starts her in "Pilot Hiring Co", so the spec reruns. Who is offered the line and the server's membership
// re-check are tested in apps/web features/desk and tests/integration/src/workspaces.test.ts.
const LINE = 'See a filled job in the demo workspace Meridian Talent';
const stamp = Date.now();
const salma = `salma.pilot+${stamp}@example.com`;
let salmaId: string;
let pilot: string;
let meridian: string;

const db = () => createDb(databaseUrl, { max: 1 });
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
  const client = db();
  try {
    await createWorkspaces(client, createAudit(client)).switchWorkspace({ userId: salmaId }, pilot);
  } finally {
    await client.$client.end();
  }
});

const openDesk = async (page: Page, email: string) => {
  await signIn(page, { email });
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  await expect(page.getByText('No open jobs yet.')).toBeVisible();
};
const workspaceShown = (page: Page, name: string) =>
  expect(page.getByRole('button', { name: `Switch workspace: ${name}` })).toBeVisible();

test('Scenario: Choosing the line switches to the demo workspace through the existing switch', async ({ page }) => {
  await openDesk(page, salma);
  // Nothing switches until she chooses the line.
  await workspaceShown(page, 'Pilot Hiring Co');
  await expectAccessible(page);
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
