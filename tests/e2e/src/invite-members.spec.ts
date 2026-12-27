import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-003, J1 step: Tariq, admin of the agency "Harbour Talent" (clients Falcon Pay and Dune Logistics, one job
// each), adds people from Team (AIV-P2-208, AIV-P2-209); Faisal opens the invitation seed.ts sent him to all of Dune
// Logistics' jobs. The refusals (roles, last admin, no job, places, bad link) are tests/integration workspaces.test.ts
// and add-people.test.ts, and the form's own states AddPeople.test.tsx.

const INVALID = 'This invitation is no longer valid. Ask your workspace admin for a new one.';
const token = () => process.env['E2E_INVITE_TOKEN'] ?? '';

const openMembers = async (page: Page) => {
  await signIn(page, { email: 'tariq.agency@example.com' });
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
};
const row = (page: Page, ...texts: string[]) =>
  texts.reduce(
    (rows, text) => rows.filter({ hasText: text }),
    page.getByRole('table', { name: 'Members and open invitations' }).getByRole('row'),
  );
/** A member's row: not an open invitation for the same address. */
const memberRow = (page: Page, email: string) => row(page, email).filter({ hasNotText: 'Invited by' });
/**
 * "Add people" from the team list: the addresses and the role, `ticks` in "What can they see?", the preview, Confirm,
 * then back on the team list. Email leaves in this app, so each person is emailed their own link.
 */
const addPeople = async (page: Page, emails: string[], role: string, ticks: string[] = []) => {
  await page.getByRole('link', { name: 'Add people', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add people' })).toBeVisible();
  const send = emails.length === 1 ? 'Send invitation' : `Send ${emails.length} invitations`;
  // Typed again until React has hydrated the field: before that the form counts nobody and the button stays off.
  await expect(async () => {
    await page.getByRole('textbox', { name: 'Work email' }).fill(emails.join(', '));
    await expect(page.getByRole('button', { name: send })).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await page.getByRole('radio', { name: new RegExp(`^${role}`) }).check();
  for (const tick of ticks) await page.getByRole('checkbox', { name: tick, exact: true }).check();
  await page.getByRole('button', { name: send }).click();
  await page
    .getByRole('dialog', { name: /^Preview: add / })
    .getByRole('button', { name: send })
    .click();
  await expect(
    page.getByText(emails.length === 1 ? '1 invitation sent.' : `${emails.length} invitations sent.`),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to Team' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
};
/** Presses a row's icon button (retried until React has hydrated) until `opens` shows; members are listed before invitations. */
const press = async (page: Page, email: string, button: string | RegExp, opens: Locator) => {
  await expect(async () => {
    await row(page, email).first().getByRole('button', { name: button }).click();
    await expect(opens).toBeVisible({ timeout: 1000 });
  }).toPass();
  return opens;
};
test("Scenario: Invite a client's hiring owner to that client's jobs", async ({ page }) => {
  await openMembers(page);
  await addPeople(page, ['faisal@example.com'], 'Hiring owner', ["All of Dune Logistics' jobs"]);
  // seed.ts invited Faisal too: the newest invitation is listed first.
  const invited = row(page, 'faisal@example.com', 'Invited by you').first();
  await expect(invited.getByRole('cell')).toHaveText([
    /faisal@example\.com.*Invited by you/,
    'Hiring owner',
    'Dune Logistics',
    /^Invited today /,
    /Send again.*Take back/,
  ]);
  await expectAccessible(page);
});

test("Scenario: Accepting joins the workspace with the invited role and only that client's jobs", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  await expect(page.getByText('Harbour Talent invited you to Credalent as Hiring owner.')).toBeVisible();
  await page.getByRole('link', { name: 'Continue with email' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await signIn(page, { email: 'faisal@example.com' });
  await page.getByRole('button', { name: 'Join Harbour Talent' }).click();
  // AIV-P2-217: the welcome step, whose address carries nothing, then the jobs he was given.
  await expect(page).toHaveURL(/\/invite\/welcome$/);
  await expect(page.getByRole('heading', { level: 1, name: 'You are in, faisal' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'As a hiring owner you can' })).toBeVisible();
  // His jobs' scoring guides are not approved yet, so the link opens the tab they are on.
  await page.getByRole('link', { name: /^Look at your/ }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?filter=drafts$/);
  // Used now: the same link does nothing.
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  await expect(page.getByText(INVALID)).toBeVisible();
  // Tariq sees Faisal as an active hiring owner on Dune Logistics' jobs only. Which jobs he can open is proven in
  // tests/integration (workspaces.test.ts): hiring owners have no recruiter screens yet (AIV-P1-014 adds theirs).
  const admin = await browser.newPage({ baseURL: baseURL ?? '' });
  await openMembers(admin);
  await expect(memberRow(admin, 'faisal@example.com').getByRole('cell')).toHaveText([
    /faisal@example\.com/,
    'Hiring owner',
    'Dune Logistics',
    // His last-active time is written without being waited for, so it may not be there yet.
    /^(Today |Not yet$)/,
    '',
  ]);
  await admin.close();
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
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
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
  // seed.ts jobs have no approved scoring guide, so the Jobs list files them under Drafts.
  await lina.goto('/app/jobs?filter=drafts');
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

// AIV-P2-209 "Two recruiters": one send, an invitation row each. Sara's is then taken back; a run against a database
// that already holds Bilal's shows his newest first.
test('two recruiters are added in one send, each with their own invitation; taking one back asks first', async ({
  page,
}) => {
  await openMembers(page);
  await addPeople(page, ['sara@example.com', 'bilal@example.com'], 'Recruiter');
  await expect(row(page, 'sara@example.com', 'Invited by you')).toHaveCount(1);
  await expect(row(page, 'bilal@example.com', 'Invited by you').first().getByRole('cell')).toHaveText([
    /bilal@example\.com.*Invited by you/,
    'Recruiter',
    'All jobs',
    /^Invited today /,
    /Send again.*Take back/,
  ]);
  const card = await press(
    page,
    'sara@example.com',
    'Take back the invitation to s***@example.com',
    page.getByRole('dialog', { name: 'Take back the invitation to s***@example.com?' }),
  );
  await card.getByRole('button', { name: 'Take back' }).click();
  await expect(row(page, 'sara@example.com')).toHaveCount(0);
  await expect(page.getByText('The invitation to s***@example.com was taken back.')).toBeVisible();
});
