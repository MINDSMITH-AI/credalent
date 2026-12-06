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

test.beforeEach(async ({ page }) => {
  await signIn(page, { email: 'yara@example.com', name: 'Yara Freelance' });
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();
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
  await page.keyboard.press('Enter');
  await expect(switcher(page, 'Cedar Talent')).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();

  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: 'Data Platform Engineer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Analytics Engineer' })).toHaveCount(0);

  // Back to her own workspace: only its job.
  await openMenu(page, 'Cedar Talent');
  await menu(page)
    .getByRole('menuitemradio', { name: /^Yara Freelance/ })
    .click();
  await expect(switcher(page, 'Yara Freelance')).toBeVisible();
  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: 'Analytics Engineer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Data Platform Engineer' })).toHaveCount(0);
});

test('Scenario: One workspace, no switcher', async ({ page, context }) => {
  await context.clearCookies();
  await signIn(page);
  await expect(page.getByRole('banner').getByText('Demo Hiring Co', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Switch workspace/ })).toHaveCount(0);
});

const FORBIDDEN = 'You do not have access to this. Ask your workspace admin.';
const onDb = async <T>(fn: (db: ReturnType<typeof createDb>) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await fn(db);
  } finally {
    await db.$client.end();
  }
};

test('Scenario: A refused switch shows the 403 page', async ({ page }) => {
  // Yara's user id and her two workspaces (seed.ts), read while both memberships are active.
  const { yara, own, cedar } = await onDb(async (db) => {
    const [user] = await db.execute<{ id: string }>(
      sql`select id from identity."user" where email = 'yara@example.com'`,
    );
    const mine = await createWorkspaces(db, createAudit(db)).listMyWorkspaces(user?.id ?? '');
    const id = (name: string) => mine.find((w) => w.name === name)?.id ?? '';
    return { yara: user?.id ?? '', own: id('Yara Freelance'), cedar: id('Cedar Talent') };
  });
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
    await menu(page)
      .getByRole('menuitemradio', { name: /^Cedar Talent/ })
      .click();
    await expect(page).toHaveURL(/\/app\/no-access$/);
    await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
    // The page it landed on answers 403; no workspace id or name in the address bar or browser storage.
    expect((await page.reload())?.status()).toBe(403);
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
    expect(page.url()).not.toMatch(/Cedar|Yara|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toMatch(/Cedar|Yara|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    await expectAccessibleInBothThemes(page);
    // The pointer stayed on her own workspace and nothing was audited in Cedar Talent.
    const after = await onDb(async (db) => {
      const [pointer] = await db.execute<{ id: string }>(
        sql`select workspace_id as id from workspaces.active_workspace where user_id = ${yara}`,
      );
      const switched = await withWorkspace(db, cedar, (tx) =>
        tx.execute(sql`select 1 from audit.entry where action = 'workspace.switched' and workspace_id = ${cedar}
          and actor_id = ${yara} and occurred_at >= ${since.toISOString()}`),
      );
      return { pointer: pointer?.id, switched: switched.length };
    });
    expect(after).toEqual({ pointer: own, switched: 0 });
  } finally {
    await setCedar('active');
  }
});
