import { expect, test, type Locator, type Page } from '@playwright/test';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';

// AIV-P1-003, J1 step: Tariq, admin of the agency "Harbour Talent" (clients Falcon Pay and Dune Logistics, one job
// each), invites people on Members; Faisal opens the invitation seed.ts sent him to all of Dune Logistics' jobs.

// Members and roles is a section of Settings (AIV-P1-108); its forms post to the Settings page.
const MEMBERS = '/app/settings';
const INVALID = 'This invitation is no longer valid. Ask your workspace admin for a new one.';
const token = () => process.env['E2E_INVITE_TOKEN'] ?? '';

const openMembers = async (page: Page) => {
  await signIn(page, { email: 'tariq.agency@example.com' });
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 2, name: 'Members and roles' })).toBeVisible();
};
const row = (page: Page, ...texts: string[]) =>
  texts.reduce(
    (rows, text) => rows.filter({ hasText: text }),
    page.getByRole('table', { name: 'Members and open invitations' }).getByRole('row'),
  );
/** A member's row: not an open invitation for the same address. */
const memberRow = (page: Page, email: string) => row(page, email).filter({ hasNotText: '· invited' });
const inviteDialog = (page: Page) => page.getByRole('dialog', { name: 'Invite member' });
/** Opens "Invite member" (retried until React has hydrated) and fills the address and role. */
const invite = async (page: Page, email: string, role: string) => {
  await expect(async () => {
    await page.getByRole('button', { name: 'Invite member' }).click();
    await expect(inviteDialog(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await inviteDialog(page).getByLabel('Email').fill(email);
  await inviteDialog(page).getByLabel('Role', { exact: true }).selectOption({ label: role });
};
const send = (page: Page) => inviteDialog(page).getByRole('button', { name: 'Send invitation' }).click();
/** Closes the invite dialog, so the table behind it is in reach again. */
const closeInvite = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(inviteDialog(page)).toBeHidden();
};
/** Presses a row's icon button (retried until React has hydrated) until `opens` shows; members are listed before invitations. */
const press = async (page: Page, email: string, button: string | RegExp, opens: Locator) => {
  await expect(async () => {
    await row(page, email).first().getByRole('button', { name: button }).click();
    await expect(opens).toBeVisible({ timeout: 1000 });
  }).toPass();
  return opens;
};
/** Opens a member's "Change the role of" dialog. */
// A row's buttons and dialogs name the person by display name, else a masked address, never the raw one (AIV-P1-381,
// AIV-P1-357); a display name follows the sign-in provider's, so these match the action and the row picks the person.
const changeRole = (page: Page, email: string) =>
  press(page, email, /^Change the role of /, page.getByRole('dialog', { name: /^Change the role of / }));

// AIV-P1-381: the display name typed at invite is stored with the invitation and shown on its row, not the login.
test('Scenario: Display names: an invitation shows the name typed', async ({ page }) => {
  await openMembers(page);
  await invite(page, 'hana.invited@example.com', 'Recruiter');
  await inviteDialog(page).getByLabel('Name').fill('Hana Invited');
  await send(page);
  await closeInvite(page);
  const invited = row(page, 'hana.invited@example.com', '· invited').first();
  await expect(invited.getByRole('cell').first()).toContainText('Hana Invited');
});

test("Scenario: Invite a client's hiring owner to that client's jobs", async ({ page }) => {
  await openMembers(page);
  await invite(page, 'faisal@example.com', 'Hiring owner');
  await inviteDialog(page).getByLabel('Job title').fill('Head of Engineering, Dune Logistics');
  await inviteDialog(page).getByLabel("All of Dune Logistics' jobs").check();
  await send(page);
  await expect(
    page.getByText(/^Invitation sent to faisal@example\.com\. It expires on \d{1,2} [A-Z][a-z]+ \d{4}\.$/),
  ).toBeVisible();
  await closeInvite(page);
  // seed.ts invited Faisal too: the newest invitation is listed first.
  const invited = row(page, 'faisal@example.com', '· invited').first();
  await expect(invited.getByRole('cell')).toHaveText([
    /Head of Engineering, Dune Logistics.*faisal@example\.com/,
    'Hiring owner · invited',
    'Dune Logistics',
    '',
  ]);
});

test('Scenario: Invite an interviewer to one job', async ({ page }) => {
  await openMembers(page);
  await invite(page, 'lina@example.com', 'Interviewer');
  await inviteDialog(page).getByLabel('Staff Backend Engineer').check();
  await send(page);
  await closeInvite(page);
  await expect(row(page, 'lina@example.com', '· invited').getByRole('cell').nth(2)).toHaveText(
    'Staff Backend Engineer',
  );
});

test('Scenario: A hiring owner or interviewer needs at least one job', async ({ page }) => {
  await openMembers(page);
  await invite(page, 'huda@example.com', 'Hiring owner');
  await send(page);
  await expect(page.getByText('Choose the jobs this person works on.')).toBeVisible();
  await closeInvite(page);
  await expect(row(page, 'huda@example.com')).toHaveCount(0);
});

test('Scenario: Recruiters and admins get the whole workspace', async ({ page }) => {
  await openMembers(page);
  await invite(page, 'omar.agency@example.com', 'Recruiter');
  await expect(page.getByRole('group', { name: 'Jobs this person works on' })).toHaveCount(0);
  await expect(page.getByText('Workspace admins and recruiters see every job.')).toBeVisible();
  await send(page);
  await closeInvite(page);
  await expect(row(page, 'omar.agency@example.com', '· invited').getByRole('cell').nth(2)).toHaveText('All jobs');
});

test('Scenario: The last admin cannot be removed', async ({ page }) => {
  await openMembers(page);
  const own = await changeRole(page, 'tariq.agency@example.com');
  await own.getByLabel(/^Role for /).selectOption({ label: 'Recruiter' });
  await own.getByRole('button', { name: 'Change role' }).click();
  await expect(own.getByText('A workspace needs at least one admin.')).toBeVisible();
  await page.reload();
  await expect(row(page, 'tariq.agency@example.com').getByRole('cell').nth(1)).toHaveText('Workspace admin');
});

// AIV-P1-301: Tariq's role is changed to recruiter after the page loaded; each Members form then redirects to the 403
// page, writes no audit row and queues no email.
// SAFETY: mutation check: removed refusedToNoAccess from inviteMember and manageMember -> both tests failed (the page stayed on Members)
// SAFETY: mutation check: skipped the module's member.invite authorisation -> the invitation and audit assertions failed
const refused = (title: string, act: (page: Page) => Promise<void>, audited: string) =>
  test(`Scenario: ${title} shows the No access page and changes nothing`, async ({ page }) => {
    await openMembers(page);
    const db = createDb(databaseUrl, { max: 1 });
    const [user] = await db.execute<{ id: string }>(
      sql`select id from identity."user" where email = 'tariq.agency@example.com'`,
    );
    // His active workspace, the one the actions run in: a reused local database holds a Harbour Talent per seed run.
    const harbour = { id: (await createWorkspaces(db, createAudit(db)).activeWorkspace(user?.id ?? '')) ?? '' };
    const inHarbour = <T>(fn: (tx: Parameters<Parameters<typeof withWorkspace>[2]>[0]) => Promise<T>) =>
      withWorkspace(db, harbour?.id ?? '', fn);
    const setRole = (role: string) =>
      inHarbour((tx) =>
        tx.execute(
          sql`update workspaces.member set role = ${role} where workspace_id = ${harbour?.id} and user_id = ${user?.id}`,
        ),
      );
    const count = (query: ReturnType<typeof sql>) =>
      inHarbour(async (tx) => Number((await tx.execute<{ n: string }>(query))[0]?.n));
    const before = {
      audit: await count(sql`select count(*) n from audit.entry where action = ${audited}`),
      invitations: await count(sql`select count(*) n from workspaces.invitation where email = 'refused@example.com'`),
      queued: await count(sql`select count(*) n from notifications.message where template = 'member-invitation'`),
    };
    try {
      await setRole('recruiter');
      const action = page.waitForResponse(
        (r) => 'next-action' in r.request().headers() && new URL(r.url()).pathname === MEMBERS,
      );
      await act(page);
      expect((await (await action).allHeaders())['x-action-redirect']).toBe('/no-access;push');
      await expect(page).toHaveURL(/\/no-access$/);
      await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
      expect((await page.reload())?.status()).toBe(403);
      expect(page.url()).not.toMatch(/Harbour|tariq|refused|[0-9a-f]{8}-[0-9a-f]{4}-/i);
      await expectAccessibleInBothThemes(page);
      // Nothing changed: no audit row, no invitation, no email queued, and the role is what the DB set.
      expect(await count(sql`select count(*) n from audit.entry where action = ${audited}`)).toBe(before.audit);
      expect(await count(sql`select count(*) n from workspaces.invitation where email = 'refused@example.com'`)).toBe(
        before.invitations,
      );
      expect(await count(sql`select count(*) n from notifications.message where template = 'member-invitation'`)).toBe(
        before.queued,
      );
      expect(
        await inHarbour(
          async (tx) =>
            (
              await tx.execute<{ role: string }>(
                sql`select role from workspaces.member where workspace_id = ${harbour?.id} and user_id = ${user?.id}`,
              )
            )[0]?.role,
        ),
      ).toBe('recruiter');
    } finally {
      await setRole('admin');
      await db.$client.end();
    }
  });

refused(
  'A refused invitation',
  async (page) => {
    await invite(page, 'refused@example.com', 'Recruiter');
    await send(page);
  },
  'member.invited',
);
refused(
  'A refused role change',
  async (page) => {
    const own = await changeRole(page, 'tariq.agency@example.com');
    await own.getByLabel(/^Role for /).selectOption({ label: 'Hiring owner' });
    await own.getByRole('button', { name: 'Change role' }).click();
  },
  'member.role_changed',
);

test('Settings leads an admin to Members and roles', async ({ page }) => {
  await signIn(page, { email: 'tariq.agency@example.com' });
  await page.goto('/app/settings');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Members and roles' })
    .click();
  await expect(page).toHaveURL(/\/app\/settings#members$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Members and roles' })).toBeInViewport();
});

// AIV-P1-108: Settings is not a screen of an interviewer's, so its old Members address is not found for them, as
// /app/settings is; a recruiter lands on the section without the table (settings.spec.ts).
test('only an admin opens Members: an interviewer does not find it', async ({ page }) => {
  await signIn(page, { email: 'rami@example.com' });
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Members and roles' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Members and open invitations' })).toHaveCount(0);
});

test("Scenario: Accepting joins the workspace with the invited role and only that client's jobs", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  await expect(page.getByText('Harbour Talent invited you to Credalent as Hiring owner.')).toBeVisible();
  await page.getByRole('link', { name: 'Sign in or create an account' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await signIn(page, { email: 'faisal@example.com' });
  await page.getByRole('button', { name: 'Join Harbour Talent' }).click();
  await expect(page).toHaveURL(/\/app$/);
  // Used now: the same link does nothing.
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  await expect(page.getByText(INVALID)).toBeVisible();
  // Tariq sees Faisal as an active hiring owner on Dune Logistics' jobs only. Which jobs he can open is proven in
  // tests/integration (workspaces.test.ts): hiring owners have no recruiter screens yet (AIV-P1-014 adds theirs).
  const admin = await browser.newPage({ baseURL: baseURL ?? '' });
  await openMembers(admin);
  await expect(memberRow(admin, 'faisal@example.com').getByRole('cell')).toHaveText([
    /Head of Engineering, Dune Logistics.*faisal@example\.com/,
    'Hiring owner',
    'Dune Logistics',
    '',
  ]);
  await admin.close();
});

test('Scenario Outline: a link that matches no invitation does nothing', async ({ page }) => {
  await page.goto('/invite?token=not-a-real-token');
  await expect(page).toHaveTitle('Invitation not valid · Credalent');
  await expect(page.getByRole('heading', { level: 1, name: 'Invitation not valid' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Credalent' })).toBeVisible();
  await expect(page.getByText(INVALID)).toBeVisible();
});

test("Scenario: Changing a member's jobs: Edit jobs uses the same picker", async ({ page }) => {
  await openMembers(page);
  const dialog = await press(
    page,
    'rami@example.com',
    /^Edit jobs for /,
    page.getByRole('dialog', { name: /^Jobs for / }),
  );
  await expect(dialog.getByLabel('Staff Backend Engineer')).toBeChecked();
  await dialog.getByLabel('Staff Backend Engineer').uncheck();
  await dialog.getByLabel('Senior Product Manager, Payments').check();
  await dialog.getByRole('button', { name: 'Save jobs' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, 'rami@example.com').getByRole('cell').nth(2)).toHaveText('Senior Product Manager, Payments');
});

// AIV-P2-060 Scenario: The active-workspace pointer follows membership. Lina's active workspace was Gulf Talent Partners
// until she was removed from it (seed.ts), so she lands on her other workspace, Harbour Talent; removed from that too,
// she has none and gets the no-workspace page, never the 403 page. The mutation-checked proof is workspaces.test.ts.
test('removing a member asks first, then takes them off the list and out of the workspace', async ({
  page,
  browser,
  baseURL,
}) => {
  const lina = await browser.newPage({ baseURL: baseURL ?? '' });
  await signIn(lina, { email: 'lina@example.com' });
  await lina.goto('/app/jobs');
  await expect(lina.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  // Harbour Talent, not Gulf: the top bar names it with no switcher, as Gulf is no longer hers (AIV-P1-055), and only
  // Harbour's jobs carry clients.
  await expect(lina.getByRole('banner').getByText('Harbour Talent', { exact: true })).toBeVisible();
  await expect(lina.getByRole('button', { name: /^Switch workspace/ })).toHaveCount(0);
  await expect(
    lina.getByRole('article').filter({ hasText: 'Senior Product Manager, Payments' }).filter({ hasText: 'Falcon Pay' }),
  ).toHaveCount(1);

  await openMembers(page);
  const dialog = await press(page, 'lina@example.com', /^Remove /, page.getByRole('dialog', { name: /^Remove .+\?$/ }));
  await expect(
    dialog.getByText(
      'They lose access to this workspace from the next page they open. Their job access is removed too.',
    ),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove member' }).click();
  await expect(dialog).toBeHidden();
  await expect(memberRow(page, 'lina@example.com')).toHaveCount(0);

  await lina.goto('/app/jobs');
  await expect(lina.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
  await expect(lina.getByRole('heading', { level: 1, name: 'Jobs' })).toHaveCount(0);
  await lina.close();
});

test('revoking an invitation takes it off the list', async ({ page }) => {
  await openMembers(page);
  await invite(page, 'sara@example.com', 'Recruiter');
  await send(page);
  await closeInvite(page);
  await expect(row(page, 'sara@example.com', '· invited')).toHaveCount(1);
  await row(page, 'sara@example.com')
    .getByRole('button', { name: 'Revoke the invitation for s***@example.com' })
    .click();
  await expect(row(page, 'sara@example.com')).toHaveCount(0);
});

for (const theme of themes) {
  test(`axe passes on the Edit jobs and Remove dialogs, from the keyboard (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await openMembers(page);
    // The row's icon buttons from the keyboard: Edit jobs, then Remove.
    const jobsButton = row(page, 'rami@example.com')
      .first()
      .getByRole('button', { name: /^Edit jobs for / });
    await expectAccessible(page);
    const dialog = page.getByRole('dialog');
    await expect(async () => {
      await jobsButton.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: /^Jobs for / })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Focus goes back to the button that opened the dialog.
    await expect(jobsButton).toBeFocused();
    await row(page, 'rami@example.com')
      .first()
      .getByRole('button', { name: /^Remove / })
      .click();
    await expect(page.getByRole('dialog', { name: /^Remove .+\?$/ })).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });
}

for (const theme of themes) {
  test(`axe passes on Members and the invitation page (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await openMembers(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await invite(page, 'axe@example.com', 'Interviewer');
    await expectAccessible(page);
    await page.goto('/invite?token=not-a-real-token');
    await expectAccessible(page);
    await context.clearCookies({ name: '__Host-credalent-session' });
    await page.goto(`/invite?token=${encodeURIComponent(token())}`);
    await expect(page.getByText(/invited you to Credalent|no longer valid/)).toBeVisible();
    await expectAccessible(page);
  });
}

test('Members works from the keyboard: "Invite member" opens the form, Tab reaches its fields, Enter sends it', async ({
  page,
}) => {
  await openMembers(page);
  const opener = page.getByRole('button', { name: 'Invite member' });
  await expect(async () => {
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(inviteDialog(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const form = inviteDialog(page);
  await form.getByLabel('Email').focus();
  await page.keyboard.type('nadia@example.com');
  await page.keyboard.press('Tab');
  // The optional display name sits between the address and the role (AIV-P1-381).
  await expect(form.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Role', { exact: true })).toBeFocused();
  await form.getByLabel('Role', { exact: true }).selectOption({ label: 'Recruiter' });
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Job title')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Send invitation' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^Invitation sent to nadia@example\.com\. It expires on /)).toBeVisible();
});
