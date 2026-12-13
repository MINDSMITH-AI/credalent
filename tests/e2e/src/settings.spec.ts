import { createAudit } from '@credalent/audit/composition';
import { createIdentity } from '@credalent/identity/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import type { SettingsPatch } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible, themes, volatile } from './gallery.ts';
import { expectRefused } from './refused.ts';
import { openAreas } from './settings-areas.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-108, J1: Workspace settings in the Settings artboard's sections. A workspace of its own, so the timings other
// specs read never change: its admin, a Head of Engineering who owns two jobs, and an open invitation for the CPO,
// Payments. Zaid is a recruiter in Oasis Talent (seed.ts).

const SAVED = 'Settings saved. New links, invitations and sessions use them. Existing ones keep their expiry.';
const stamp = Date.now();
const admin = `settings.admin.${stamp}@example.com`;
const name = `Settings Partners ${stamp}`;
let workspaceId = '';
let adminId = '';

async function inWorkspace<T>(run: (db: ReturnType<typeof createDb>) => Promise<T>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await run(db);
  } finally {
    await db.$client.end();
  }
}

/** Sets the workspace's settings through the module, as an admin would. */
const setSettings = (patch: SettingsPatch) =>
  inWorkspace((db) => {
    const workspaces = createWorkspaces(db, createAudit(db));
    return workspaces.withWorkspace({ userId: adminId }, workspaceId, (ctx) => workspaces.updateSettings(ctx, patch));
  });

test.beforeAll(async () => {
  ({ workspaceId, creatorUserId: adminId } = await approvedWorkspace(admin, name));
  await inWorkspace(async (db) => {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const head = await syntheticUser(db, `settings.head.${stamp}@example.com`);
    // AIV-P1-381: a real name, so no login handle shows (syntheticUser names a user by their handle).
    await createIdentity(db, { trustedIssuer: 'e2e-seed' }).setDisplayName(head, 'Hana Owner');
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${head}, 'hiring_owner', 'active', 'Head of Engineering')`),
    );
    await workspaces.withWorkspace({ userId: adminId }, workspaceId, async (ctx) => {
      for (const title of ['Senior AI Engineer', 'Staff Backend Engineer'])
        await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic settings job.`,
          hiringOwnerUserId: head,
          synthetic: true,
        });
      const payments = await jobs.createJob(ctx, {
        title: 'Senior Product Manager, Payments',
        jobType: 'ai_llm_engineering',
        description: 'Senior Product Manager, Payments, synthetic settings job.',
        synthetic: true,
      });
      // Emailed (a sender is given), so the row reads "invited", not "link copied".
      await workspaces.inviteMember(
        ctx,
        {
          email: `settings.cpo.${stamp}@example.com`,
          role: 'hiring_owner',
          title: 'CPO, Payments',
          jobIds: [payments.id],
          clientIds: [],
        },
        async () => {},
      );
    });
  });
});

async function openFromSidebar(page: Page, email: string) {
  await signIn(page, { email });
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true });
  // On a phone the sidebar sits behind the top bar's Menu button (AIV-P1-358); retried until React has hydrated.
  const menu = page.getByRole('banner').getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible())
    await expect(async () => {
      if (!(await link.isVisible())) await menu.click();
      await expect(link).toBeVisible({ timeout: 1000 });
    }).toPass();
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  await openAreas(page);
}
const section = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true });
const reminders = (page: Page) => page.getByLabel('Evidence request reminders');
const saveDefaults = (page: Page) => page.getByRole('button', { name: 'Save defaults' });

// AIV-P1-381, AIV-P1-516
test('Scenario Outline: Six areas, closed until opened, and one primary per section', async ({ page }) => {
  await signIn(page, { email: admin });
  await page.goto('/app/settings');
  await expect(page.getByText('Six areas. Open one to change it.')).toBeVisible();
  const toggles = page.getByRole('button', { name: /^Show details, / });
  await expect(toggles).toHaveCount(6);
  for (const toggle of await toggles.all()) await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await openAreas(page);
  for (const [title, primary] of [
    ['Branding', 'Save branding'],
    ['Members and roles', 'Invite member'],
    ['Hiring defaults', 'Save defaults'],
  ] as const)
    await expect(section(page, title).locator(':is(a, button).bg-action')).toHaveText([primary]);
  await expect(page.getByText('Scores, evidence and status colours always stay Credalent’s.')).toBeVisible();
  await expect(
    page.getByText('An agent can do what you can do. Every change still waits for your confirmation.'),
  ).toBeVisible();
});

test('Scenario: Shared accordion: a chevron button, Enter and Space toggle it, aria-expanded follows', async ({
  page,
}) => {
  await openFromSidebar(page, admin);
  const fold = page.getByRole('button', { name: 'Links and reminders' });
  const field = page.getByLabel('Client shortlist link lasts');
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(fold.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.locator('main details')).toHaveCount(0);
  await expect(async () => {
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass();
  await expect(field).toBeVisible();
  await page.keyboard.press('Space');
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(field).toBeHidden();
});

test('Scenario: Members actions are icon buttons with tooltips and names, and there is no Edit column', async ({
  page,
}) => {
  await openFromSidebar(page, admin);
  const table = section(page, 'Members and roles').getByRole('table', { name: 'Members and open invitations' });
  await expect(table.getByRole('columnheader', { name: 'Edit' })).toHaveCount(0);
  await expect(table.getByRole('button', { name: /^Edit [a-z.0-9]+@/ })).toHaveCount(0);
  const head = table.getByRole('row').filter({ hasText: 'Head of Engineering' });
  const roleButton = head.getByRole('button', { name: 'Change the role of Hana Owner' });
  await expect(head.getByRole('button')).toHaveCount(3);
  await expect(async () => {
    await roleButton.blur();
    await roleButton.focus();
    await expect(page.getByRole('tooltip')).toHaveText('Change role', { timeout: 1000 });
  }).toPass();
  const cpo = table.getByRole('row').filter({ hasText: 'CPO, Payments' });
  await expect(cpo.getByRole('button', { name: /^Revoke the invitation for/ })).toBeVisible();
});

test('Scenario: Display names: Settings and the hiring-owner dropdown show the name, not the login', async ({
  page,
}) => {
  await openFromSidebar(page, admin);
  await expect(section(page, 'Members and roles').getByText('Hana Owner')).toBeVisible();
  await page.goto('/app/jobs/new');
  const options = await page.getByLabel('Hiring owner').locator('option').allTextContents();
  expect(options).toContain('Hana Owner');
  expect(options.join(' ')).not.toContain(`settings.head.${stamp}`);
});

test('Scenario: Branding preview shows the workspace name, not another company', async ({ page }) => {
  await openFromSidebar(page, admin);
  const branding = section(page, 'Branding');
  const preview = branding.getByText('Preview: what a candidate sees').locator('xpath=..');
  await expect(preview).toContainText(name);
  await expect(preview).not.toContainText('Falcon Pay');
  await expect(preview).not.toContainText('DIFC');
});

for (const theme of themes)
  test(`Scenario: Settings at 390 px is axe clean, with the accordion open (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await openFromSidebar(page, admin);
    await expect(async () => {
      await page.getByRole('button', { name: 'Links and reminders' }).click();
      await expect(page.getByLabel('Client shortlist link lasts')).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expectAccessibleInBothThemes(page);
  });

for (const theme of themes)
  test(`Scenarios: The page and its sections, the guardrails, by keyboard and axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await openFromSidebar(page, admin);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The artboard's six areas, in its order.
    await expect(page.getByRole('button', { name: /^Show details, / })).toHaveCount(6);
    // Each section has at most one primary button.
    for (const title of ['Branding', 'Members and roles', 'Hiring defaults', 'Integrations'])
      expect(await section(page, title).locator(':is(a, button).bg-action').count()).toBeLessThanOrEqual(1);
    await expect(section(page, 'Members and roles').locator(':is(a, button).bg-action')).toHaveText(['Invite member']);
    await expect(section(page, 'Hiring defaults').locator(':is(a, button).bg-action')).toHaveText(['Save defaults']);
    // The guardrails: "Always on" with a lock, and no control.
    for (const guardrail of ['No automatic rejection', 'Human decision']) {
      const row = section(page, 'Hiring defaults').locator('div.border-t').filter({ hasText: guardrail });
      await expect(row).toContainText('Always on');
      await expect(row.locator('svg')).toHaveCount(1);
      await expect(row.locator('select, input, button')).toHaveCount(0);
    }
    await expectAccessible(page);

    // Keyboard: Tab walks the section's controls.
    await reminders(page).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Feedback to candidates not taken forward')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Edit rounds' })).toBeFocused();
  });

for (const theme of themes)
  test(`Settings against the artboard (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await openFromSidebar(page, admin);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(section(page, 'Hiring defaults')).toBeVisible();
    // The workspace name and the members' logins carry this run's timestamp.
    await expect(page).toHaveScreenshot(`settings-${theme}.png`, { fullPage: true, mask: volatile(page) });
  });

test('Scenario: Members and roles', async ({ page }) => {
  await openFromSidebar(page, admin);
  const members = section(page, 'Members and roles');
  // The count is said twice: the People and jobs area's line and the section's own lead.
  await expect(members.getByText('3 members', { exact: true })).toBeVisible();
  await expect(page.getByText('3 members', { exact: true })).toHaveCount(2);
  const table = members.getByRole('table', { name: 'Members and open invitations' });
  await expect(table.getByRole('columnheader')).toHaveText(['Member', 'Role', 'Jobs they can see', 'Actions']);
  const head = table.getByRole('row').filter({ hasText: 'Head of Engineering' });
  await expect(head.getByRole('cell').first()).toContainText('Hana Owner');
  await expect(head.getByRole('cell').nth(1)).toHaveText('Hiring owner');
  await expect(head.getByRole('cell').nth(2)).toContainText('Senior AI Engineer');
  await expect(head.getByRole('cell').nth(2)).toContainText('Staff Backend Engineer');
  const cpo = table.getByRole('row').filter({ hasText: 'CPO, Payments' });
  await expect(cpo.getByRole('cell').nth(1)).toHaveText('Hiring owner · invited');
  await expect(cpo.getByRole('cell').nth(2)).toHaveText('Senior Product Manager, Payments');
  await expect(page.getByRole('heading', { level: 2, name: 'What each role can do' })).toBeVisible();
  await expect(
    page.getByText(
      'Every job: create jobs, draft and approve scoring guides, import, request evidence and record decisions.',
    ),
  ).toBeVisible();
});

test('Scenario: Reminder presets save the stored timings, and the change is audited', async ({ page }) => {
  await setSettings({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  await expect(reminders(page).locator('option:checked')).toHaveText('After 2 days, at most twice');
  // Retried until React has hydrated: a choice made before it is lost (the server-rendered select keeps its value).
  await expect(async () => {
    await reminders(page).selectOption({ label: 'After 3 days, once' });
    await saveDefaults(page).click();
    await expect(page.getByText(SAVED)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const stored = await inWorkspace((db) =>
    withWorkspace(db, workspaceId, async (tx) => ({
      value: (await tx.execute<{ value: Record<string, unknown> }>(sql`select value from workspaces.settings`))[0]
        ?.value,
      audited: [
        ...(await tx.execute<{ after: Record<string, unknown> }>(
          sql`select after from audit.entry where action = 'workspace.settings_changed' order by occurred_at desc, seq desc limit 1`,
        )),
      ],
    })),
  );
  expect(stored.value).toMatchObject({ evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 });
  expect(stored.audited).toEqual([{ after: { evidenceFollowUpAfterDays: 3, evidenceFollowUpMax: 1 } }]);
  await page.reload();
  await expect(reminders(page).locator('option:checked')).toHaveText('After 3 days, once');
});

test('Scenario: A stored value outside the presets', async ({ page }) => {
  await setSettings({ evidenceFollowUpAfterDays: 4, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  const custom = reminders(page).locator('option:checked');
  await expect(custom).toHaveText('Custom: after 4 days, at most 2 times');
  await expect(custom).toBeDisabled();
});

test('Scenario: Old addresses still work', async ({ page }) => {
  await signIn(page, { email: admin });
  for (const [path, id, title] of [
    ['members', 'members', 'Members and roles'],
    ['branding', 'branding', 'Branding'],
    ['integrations', 'integrations', 'Integrations'],
  ] as const) {
    await page.goto(`/app/settings/${path}`);
    await expect(page).toHaveURL(new RegExp(`/app/settings#${id}$`));
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeInViewport();
  }
});

test('Scenario: Other roles read only', async ({ page }) => {
  await openFromSidebar(page, 'zaid@example.com');
  await expect(page.getByText('Only an admin can change these settings')).toBeVisible();
  for (const button of ['Save defaults', 'Save timings', 'Save branding', 'Invite member', 'Turn on', 'Turn off'])
    await expect(page.getByRole('button', { name: button })).toHaveCount(0);
  await expect(reminders(page)).toBeDisabled();
  // Inside the closed "Links and reminders", so by its label: the role engine skips folded content.
  await expect(page.getByLabel('Client shortlist link lasts')).toHaveAttribute('readonly', '');
  // Only an admin lists members; the role guide is for everyone.
  await expect(page.getByRole('table', { name: 'Members and open invitations' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'What each role can do' })).toBeVisible();
  await expectAccessible(page);
});

// The admin check itself is mutation-checked in tests/integration/src/workspaces.test.ts (updateSettings without
// authorize). This proves the refused save reaches the 403 page and stores nothing.
test('Scenario: A save by someone no longer an admin is refused with the 403 page and changes nothing', async ({
  page,
}) => {
  await setSettings({ evidenceFollowUpAfterDays: 2, evidenceFollowUpMax: 2 });
  await openFromSidebar(page, admin);
  await expect(async () => {
    await reminders(page).selectOption({ label: 'Never' });
    await expect(reminders(page).locator('option:checked')).toHaveText('Never', { timeout: 1000 });
  }).toPass();
  await expectRefused(page, admin, sql`select value from workspaces.settings where workspace_id = ${workspaceId}`, () =>
    saveDefaults(page).click(),
  );
});
