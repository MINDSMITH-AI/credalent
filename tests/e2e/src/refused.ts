import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, type Page } from '@playwright/test';
import { sql, type SQL } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';

// AIV-P1-302: a server action refused because the member's access changed after their page loaded.

/**
 * Makes `email`, an admin, an interviewer with no job granted in their active workspace while `run` runs, then an admin
 * again. `stored` reads `query` with every job in scope, and the number of audit rows that have them as actor.
 */
export async function whileDemoted(
  email: string,
  run: (stored: (query: SQL) => Promise<{ rows: unknown[]; audited: number }>) => Promise<void>,
) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
    const userId = user?.id ?? '';
    const workspaceId = (await createWorkspaces(db, createAudit(db)).activeWorkspace(userId)) ?? '';
    const setRole = (role: 'admin' | 'interviewer') =>
      withWorkspace(db, workspaceId, (tx) =>
        tx.execute(
          sql`update workspaces.member set role = ${role} where workspace_id = ${workspaceId} and user_id = ${userId}`,
        ),
      );
    try {
      await setRole('interviewer');
      await run((query) =>
        withWorkspace(db, workspaceId, async (tx) => {
          await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
          const audited = await tx.execute(sql`select 1 from audit.entry where actor_id = ${userId}`);
          return { rows: [...(await tx.execute(query))], audited: audited.length };
        }),
      );
    } finally {
      await setRole('admin');
    }
  } finally {
    await db.$client.end();
  }
}

/**
 * `act` calls a server action as `email`, demoted after the page loaded: what `query` reads and the audit log stay as
 * they were, and the action redirects to the 403 page, whose address and browser storage name nothing.
 */
export async function expectRefused(page: Page, email: string, query: SQL, act: () => Promise<void>) {
  await whileDemoted(email, async (stored) => {
    const before = await stored(query);
    expect(before.rows).not.toEqual([]);
    const action = page.waitForResponse((r) => 'next-action' in r.request().headers());
    await act();
    const { 'x-action-redirect': redirect } = await (await action).allHeaders();
    expect(await stored(query)).toEqual(before);
    await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
    expect(redirect).toBe('/no-access;push');
    expect(page.url()).toBe(new URL('/no-access', page.url()).href);
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(storage).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|Menon|Nair|Engineer|Rounds \d|Approvals Co/i);
  });
  // After the role is back, so a shared member is demoted only briefly: /no-access answers 403 to everyone.
  expect((await page.reload())?.status()).toBe(403);
  await expectAccessibleInBothThemes(page);
}
