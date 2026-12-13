import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';

// AIV-P1-055, journey J1: switch workspace from the top bar. seed.ts: Yara Freelance is admin of "Yara Freelance" (her
// active workspace, one job "Analytics Engineer") and a recruiter at "Cedar Talent" (one job "Data Platform Engineer"). Each test leaves her in
// "Yara Freelance", so the spec reruns.
test.describe.configure({ mode: 'serial' });

const switcher = (page: Page, current: string) => page.getByRole('button', { name: `Switch workspace: ${current}` });
const menu = (page: Page) => page.getByRole('menu', { name: 'Your workspaces' });
/** Opens the menu, retried until React has hydrated the button. */
const openMenu = (page: Page, current: string) =>
  expect(async () => {
    if (!(await menu(page).isVisible())) await switcher(page, current).click();
    await expect(menu(page)).toBeVisible({ timeout: 500 });
  }).toPass();

/** Both synthetic jobs are drafts (seed.ts), and the Jobs list opens on Active: show Drafts, retried until hydrated. */
const showDrafts = (page: Page) =>
  expect(async () => {
    await page.getByRole('radio', { name: /^Drafts/ }).check();
    await expect(page.getByRole('radio', { name: /^Drafts/ })).toBeChecked({ timeout: 1000 });
  }).toPass();

const FORBIDDEN = 'You do not have access to this. Ask your workspace admin.';
const onDb = async <T>(fn: (db: ReturnType<typeof createDb>) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await fn(db);
  } finally {
    await db.$client.end();
  }
};
/** Yara's user id and her two workspaces (seed.ts), read while both memberships are active. */
const cast = () =>
  onDb(async (db) => {
    const [user] = await db.execute<{ id: string }>(
      sql`select id from identity."user" where email = 'yara@example.com'`,
    );
    const mine = await createWorkspaces(db, createAudit(db)).listMyWorkspaces(user?.id ?? '');
    const id = (name: string) => mine.find((w) => w.name === name)?.id ?? '';
    return { yara: user?.id ?? '', own: id('Yara Freelance'), cedar: id('Cedar Talent') };
  });
/** The `via` of each `workspace.switched` row by `actor` in `workspaceId` since `since`. */
const switchedTo = (workspaceId: string, actor: string, since: Date) =>
  onDb(async (db) =>
    (
      await withWorkspace(db, workspaceId, (tx) =>
        tx.execute<{ via: string }>(sql`select after->>'via' as via from audit.entry where action = 'workspace.switched'
          and workspace_id = ${workspaceId} and actor_id = ${actor} and occurred_at >= ${since.toISOString()}`),
      )
    ).map(({ via }) => via),
  );

test.beforeEach(async ({ page }) => {
  await signIn(page, { email: 'yara@example.com', name: 'Yara Freelance' });
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
});

// AIV-P1-462: with a switcher (two workspaces) the bar is one 64 px row: the search, switcher, theme toggle, Ask
// Credalent and avatar share a centre line with the sidebar logo row (2 px tolerance).
test("Scenario: The top bar is one row, on the sidebar logo row's centre line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const header = page.getByRole('banner');
  const centres = await Promise.all(
    [
      header.locator('search'),
      switcher(page, 'Yara Freelance'),
      header.getByRole('button', { name: /theme/i }),
      header.getByRole('button', { name: 'Ask Credalent' }),
      header.getByRole('link', { name: /Your account/ }),
      page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Credalent' }),
    ].map(async (locator) => {
      const box = await locator.boundingBox();
      return box ? box.y + box.height / 2 : Number.NaN;
    }),
  );
  expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(2);
  // 64 px plus the 1 px bottom border.
  expect((await header.boundingBox())?.height).toBeLessThanOrEqual(65);
});

test('Scenario: The switcher lists my workspaces, the current one selected; axe in light and dark', async ({
  page,
}) => {
  await openMenu(page, 'Yara Freelance');
  await expect(menu(page).getByRole('menuitemradio')).toHaveText([
    'Yara Freelance · Workspace admin',
    'Cedar Talent · Recruiter',
  ]);
  await expect(menu(page).getByRole('menuitemradio', { name: 'Yara Freelance · Workspace admin' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expectAccessibleInBothThemes(page);
});

test('Scenario: Switching changes what I see, and The switcher works from the keyboard', async ({ page }) => {
  const button = switcher(page, 'Yara Freelance');
  await openMenu(page, 'Yara Freelance'); // hydrated; then the keyboard path from the button
  await page.keyboard.press('Escape');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitemradio', { name: /^Yara Freelance/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitemradio', { name: /^Cedar Talent/ })).toBeFocused();
  const since = new Date();
  await page.keyboard.press('Enter');
  await expect(switcher(page, 'Cedar Talent')).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  // Audited in Cedar Talent with her as actor, from the app.
  const { yara, cedar } = await cast();
  expect(await switchedTo(cedar, yara, since)).toEqual(['app']);
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();

  await page.goto('/app/jobs');
  await showDrafts(page);
  await expect(page.getByRole('link', { name: 'Data Platform Engineer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Analytics Engineer' })).toHaveCount(0);

  // Back to her own workspace: only its job.
  await openMenu(page, 'Cedar Talent');
  await menu(page)
    .getByRole('menuitemradio', { name: /^Yara Freelance/ })
    .click();
  await expect(switcher(page, 'Yara Freelance')).toBeVisible();
  await page.goto('/app/jobs');
  await showDrafts(page);
  await expect(page.getByRole('link', { name: 'Analytics Engineer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Data Platform Engineer' })).toHaveCount(0);
});

test('Scenario: One workspace, no switcher', async ({ page, context }) => {
  await context.clearCookies();
  await signIn(page);
  await expect(page.getByRole('banner').getByText('Demo Hiring Co', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Switch workspace/ })).toHaveCount(0);
});

test('Scenario: A refused switch shows the 403 page', async ({ page }) => {
  const { yara, own, cedar } = await cast();
  const setCedar = (status: 'active' | 'removed') =>
    onDb((db) =>
      withWorkspace(db, cedar, (tx) =>
        tx.execute(
          sql`update workspaces.member set status = ${status} where workspace_id = ${cedar} and user_id = ${yara}`,
        ),
      ),
    );
  await openMenu(page, 'Yara Freelance');
  const since = new Date();
  try {
    await setCedar('removed');
    const action = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/app'));
    await menu(page)
      .getByRole('menuitemradio', { name: /^Cedar Talent/ })
      .click();
    // The action refused and sent her to the 403 page by a path that names no workspace.
    expect((await action).headers()['x-action-redirect']).toBe('/no-access;push');
    await expect(page).toHaveURL(/\/no-access$/);
    await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
    // The page it landed on answers 403; no workspace id or name in the address bar or browser storage.
    expect((await page.reload())?.status()).toBe(403);
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
    expect(page.url()).not.toMatch(/Cedar|Yara|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toMatch(/Cedar|Yara|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    await expectAccessibleInBothThemes(page);
    // The pointer stayed on her own workspace and nothing was audited in Cedar Talent.
    const [pointer] = await onDb((db) =>
      db.execute<{ id: string }>(
        sql`select workspace_id as id from workspaces.active_workspace where user_id = ${yara}`,
      ),
    );
    expect({ pointer: pointer?.id, switched: await switchedTo(cedar, yara, since) }).toEqual({
      pointer: own,
      switched: [],
    });
  } finally {
    await setCedar('active');
  }
});

// AIV-P1-346 "403 offers a way forward": with both memberships active, Yara's 403 page offers Back to desk, Switch
// workspace (her other one, by name) and Sign out.
test('Scenario: With more than one workspace, the 403 page offers to switch', async ({ page }) => {
  expect((await page.goto('/no-access'))?.status()).toBe(403);
  await expect(page.getByRole('link', { name: 'Back to desk' })).toHaveAttribute('href', '/app');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByText('Switch workspace', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cedar Talent' })).toBeVisible();
  await expectAccessibleInBothThemes(page);
});
