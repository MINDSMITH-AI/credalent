import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { css, expectAccessible, hydrated, primaryButtons, themes } from './gallery.ts';
import { WAITING } from './workspaces.ts';

// The ink Panel's ground per theme (Credalent Blue tokens: panel), light #142343, dark surface-raised #1C2743.
const INK = { light: 'rgb(20, 35, 67)', dark: 'rgb(28, 39, 67)' } as const;

// AIV-P1-001 J1 step 1: a recruiter signs in with no workspace yet, creates one and lands in it. While new workspaces
// need approval (AIV-P2-039, on by default) it shows the waiting page; ops-approvals.spec.ts continues the journey.
// Each run signs in as a new synthetic address (Nadia, the solo recruiter persona), so a reused database works too.

for (const theme of themes) {
  test(`Scenario: A new workspace is created and I land in it (waiting for approval), from the keyboard (${theme})`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: `nadia+${theme}-${Date.now()}@example.com` });
    // AIV-P1-165 "Someone with no workspace is offered to create one first": the one primary action, with asking an
    // admin as the secondary line below it.
    await expect(page.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
    const create = page.getByRole('button', { name: 'Create workspace' });
    await expect(primaryButtons(page)).toHaveText(['Create workspace']);
    const ask = page.getByText('Joining a team instead? Ask your workspace admin to add you to their workspace.');
    expect((await ask.boundingBox())?.y).toBeGreaterThan((await create.boundingBox())?.y ?? Infinity);
    // AIV-P1-165 "Creating a workspace asks only what it needs": an example mail host pre-fills no company, and both
    // fields are marked optional.
    await expect(page.getByLabel('Company')).toHaveValue('');
    await expect(page.getByText('Optional', { exact: true })).toHaveCount(2);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);

    // The skip link on every page first (AIV-P1-346), then the ink panel's logo link (SignUp artboard, AIV-P1-068).
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Credalent' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Company')).toBeFocused();
    await page.keyboard.type('Demo Hiring Co');
    await page.keyboard.press('Tab');
    const focus = page.getByLabel('What do you hire for most?');
    // A pick made before React hydrates is reset by the controlled select (AIV-P1-501 flake).
    await hydrated(focus);
    await expect(focus).toBeFocused();
    await focus.selectOption({ label: 'AI and LLM engineering' });
    await page.keyboard.press('Tab');
    await expect(create).toBeFocused();
    await page.keyboard.press('Enter');

    // AIV-P1-165 "Waiting for approval says what happens next".
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
    await expect(page.getByText(WAITING)).toBeVisible();
    await expectAccessible(page);
    // Operator approval is still required before any job can be added: every recruiter route shows the waiting page.
    await page.goto('/app/jobs/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
    await expect(page.getByLabel('Job title')).toHaveCount(0);
    // She can sign out from that screen, from the keyboard.
    await page.getByRole('button', { name: 'Sign out' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/sign-in/);
  });
}

test('Scenario: "What do you hire for most?" can be left blank', async ({ page }) => {
  await signIn(page, { email: `nadia+blank-${Date.now()}@example.com` });
  await expect(page.getByLabel('What do you hire for most?')).toHaveValue('');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
});

// A refused submit (here a company over the server's 200-character limit, past the field's maxlength) takes the same
// path as a service error: the alert is announced and every field keeps what was typed.
test('Scenario: A failed create keeps what I typed', async ({ page }) => {
  await signIn(page, { email: `nadia+failed-${Date.now()}@example.com` });
  const company = page.getByLabel('Company');
  await company.evaluate((input) => input.removeAttribute('maxlength'));
  await company.fill('x'.repeat(201));
  await hydrated(page.getByLabel('What do you hire for most?'));
  await page.getByLabel('What do you hire for most?').selectOption({ label: 'Sales' });
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not create your workspace. Try again.' }),
  ).toBeVisible();
  await expect(page.getByLabel('Company')).toHaveValue('x'.repeat(201));
  await expect(page.getByLabel('What do you hire for most?')).toHaveValue('sales');
});

/** The focus and text stored with the workspace the signed-in `email` created (AIV-P1-060). */
async function storedFocus(email: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
    const [mine] = await createWorkspaces(db, createAudit(db)).listMyWorkspaces(user?.id ?? '');
    const rows = await withWorkspace(db, mine?.id ?? '', (tx) =>
      tx.execute(sql`select hiring_focus as focus, hiring_focus_other as other from workspaces.workspace`),
    );
    return [...rows];
  } finally {
    await db.$client.end();
  }
}

// AIV-P1-060 "Say what else I hire for": the field shows only for "Something else", is optional, refuses over 200
// characters before submitting, and its text is stored with the workspace.
for (const theme of themes) {
  test(`Scenario: "Something else" asks what I hire for, and the text is stored (${theme})`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    const email = `nadia+other-${theme}-${Date.now()}@example.com`;
    const urls: string[] = [];
    page.on('request', (r) => urls.push(decodeURIComponent(r.url())));
    page.on('framenavigated', (f) => urls.push(decodeURIComponent(f.url())));
    await signIn(page, { email });
    const focus = page.getByLabel('What do you hire for most?');
    // A pick made before React hydrates is reset by the controlled select (AIV-P1-501 flake).
    await hydrated(focus);
    const other = page.getByLabel('Tell us what you hire for');
    await expect(other).toHaveCount(0);
    await focus.selectOption({ label: 'Something else' });
    await expect(other).toBeVisible();
    await expect(page.getByText('Optional', { exact: true })).toHaveCount(3);
    await expectAccessible(page);
    await focus.selectOption({ label: 'Sales' });
    await expect(other).toHaveCount(0);
    await focus.selectOption({ label: 'Something else' });

    // Over 200 characters: refused on the field, nothing is sent.
    await other.fill('x'.repeat(201));
    await expect(page.getByRole('alert').filter({ hasText: 'At most 200 characters.' })).toBeVisible();
    await expectAccessible(page);
    const posts: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && r.headers()['next-action'] && posts.push(r.url()));
    await page.getByRole('button', { name: 'Create workspace' }).click();

    // From the keyboard: the select, then the new field, then the button.
    await other.fill('');
    await focus.focus();
    await page.keyboard.press('Tab');
    await expect(other).toBeFocused();
    await page.keyboard.type('Clinical research coordinators');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Create workspace' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
    // Exactly one server action ran, and it was the valid submit: the 201-character click sent nothing.
    // SAFETY: mutation check: removed the preventDefault in onSubmit -> posts had length 2 at this assertion
    expect(posts).toHaveLength(1);
    await expect(page).toHaveURL(/\/app$/);

    expect(await storedFocus(email)).toEqual([{ focus: 'other', other: 'Clinical research coordinators' }]);
    // The text is in no request or page URL: it travels in a server action's body, and the page stays on /app.
    // SAFETY: mutation check: appended the text to the redirect target in createWorkspace -> the toHaveURL above failed
    expect(urls.filter((url) => /Clinical/.test(url))).toEqual([]);
  });
}

test('Scenario: "Something else" can be left without text, and a failed create keeps the text', async ({ page }) => {
  const email = `nadia+othertext-${Date.now()}@example.com`;
  await signIn(page, { email });
  const company = page.getByLabel('Company');
  await company.evaluate((input) => input.removeAttribute('maxlength'));
  await company.fill('x'.repeat(201));
  await hydrated(page.getByLabel('What do you hire for most?'));
  await page.getByLabel('What do you hire for most?').selectOption({ label: 'Something else' });
  await page.getByLabel('Tell us what you hire for').fill('Clinical research coordinators');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'We could not create your workspace. Try again.' }),
  ).toBeVisible();
  await expect(page.getByLabel('What do you hire for most?')).toHaveValue('other');
  await expect(page.getByLabel('Tell us what you hire for')).toHaveValue('Clinical research coordinators');
  await company.fill('');
  await page.getByLabel('Tell us what you hire for').fill('');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
  expect(await storedFocus(email)).toEqual([{ focus: 'other', other: null }]);
});

// AIV-P1-068, AIV-P1-516: the SignUp artboard's ink panel (headline with mint words, three promises) in either theme, its 44 px
// fields and 48 px button, and no sideways scroll at phone width.
for (const theme of themes) {
  test(`the no-workspace page has the SignUp artboard's ink panel and sizes (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, { email: `nadia+panel-${theme}-${Date.now()}@example.com` });
    const panel = page.getByRole('complementary');
    // R-SignUp: the logo link heads the form column, not the ink panel (AuthPage.tsx, AIV-P1-516).
    await expect(page.getByRole('main').getByRole('link', { name: 'Credalent' })).toHaveAttribute('href', '/');
    // R-SignUp: the headline's last words are in mint (a span), not a highlighter mark (AuthPage.tsx).
    await expect(panel.getByRole('heading', { level: 2, name: 'A clearer view of every hire.' })).toBeVisible();
    for (const point of [
      'Define a job and agree its competencies with the hiring owner, the person who signs off the hire.',
      'See candidates ranked by work you can inspect.',
      'Keep every hiring decision with a person.',
    ])
      await expect(panel.getByRole('listitem').filter({ hasText: point })).toBeVisible();
    // The aside holds the Panel, which carries the ink ground (AuthPage.tsx).
    expect(await css(panel.locator(':scope > *').first(), 'background-color')).toBe(INK[theme]);
    expect(await css(page.getByRole('main').locator('div.max-w-110'), 'max-width')).toBe('440px');
    expect((await page.getByLabel('Company').boundingBox())?.height).toBe(44);
    expect((await page.getByLabel('What do you hire for most?').boundingBox())?.height).toBe(44);
    expect((await page.getByRole('button', { name: 'Create workspace' }).boundingBox())?.height).toBe(52);

    await page.setViewportSize({ width: 390, height: 800 });
    const [top, form] = [await panel.boundingBox(), await page.getByRole('main').boundingBox()];
    // The form stacks first on a phone, the panel below it (AuthPage.tsx).
    expect(top && form && form.y + form.height <= top.y).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// AIV-P1-301: a workspace created in another tab makes the second submit a refused action; it shows the 403 page.
// SAFETY: mutation check: removed the activeWorkspace check in createWorkspace -> this test failed (no redirect, a second workspace)
test('Scenario: Creating a second workspace from a stale tab shows the No access page', async ({ page, context }) => {
  const email = `nadia+stale-${Date.now()}@example.com`;
  await signIn(page, { email });
  await expect(page.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
  const other = await context.newPage();
  await other.goto('/app');
  await other.getByRole('button', { name: 'Create workspace' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();

  const action = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/app'));
  await page.getByRole('button', { name: 'Create workspace' }).click();
  expect((await action).headers()['x-action-redirect']).toBe('/no-access;push');
  await expect(page).toHaveURL(/\/no-access$/);
  await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this' })).toBeVisible();
  // AIV-P1-346: one workspace, so Back to desk and Sign out and no Switch workspace.
  await expect(page.getByRole('link', { name: 'Back to desk' })).toHaveAttribute('href', '/app');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByText('Switch workspace')).toHaveCount(0);
  expect((await page.reload())?.status()).toBe(403);
  await expectAccessibleInBothThemes(page);
  // She still has the one workspace, and only one "workspace.created" row was written for her.
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
    const mine = await createWorkspaces(db, createAudit(db)).listMyWorkspaces(user?.id ?? '');
    expect(mine).toHaveLength(1);
    const created = await withWorkspace(db, mine[0]?.id ?? '', (tx) =>
      tx.execute(sql`select 1 from audit.entry where action = 'workspace.created' and actor_id = ${user?.id}`),
    );
    expect(created).toHaveLength(1);
  } finally {
    await db.$client.end();
  }
  await other.reload();
  await expect(other.getByRole('heading', { level: 1, name: 'Waiting for approval' })).toBeVisible();
});
