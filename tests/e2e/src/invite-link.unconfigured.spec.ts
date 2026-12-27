import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-205, J1 step 4 with outbound email off, as on dev and in the pilot (the "unconfigured" app): Alex, admin of
// "Demo Hiring Co" (seed.ts), adds a hiring owner for "Applied AI Engineer" from Team (AIV-P2-209) and copies the
// single-use link; the invitee joins through it. Each run invites a new address, so reruns against one database do not collide.
// The module side (channel, reissue, audit, RLS, admin-only) is mutation-checked in tests/integration/workspaces.test.ts.

const MEMBERS = '/app/settings/members';
const INVALID = 'This invitation is no longer valid. Ask your workspace admin for a new one.';

const openMembers = async (page: Page) => {
  await signIn(page, { email: 'alex@example.com', name: 'Alex Recruiter' });
  await page.goto(MEMBERS);
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
};
const row = (page: Page, email: string) =>
  page.getByRole('table', { name: 'Members and open invitations' }).getByRole('row').filter({ hasText: email });
/** "Add people": `email` as hiring owner of Applied AI Engineer; returns the link shown once after Confirm. */
async function createLink(page: Page, email: string): Promise<string> {
  await page.getByRole('link', { name: 'Add people', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add people' })).toBeVisible();
  const create = page.getByRole('button', { name: 'Create invitation link' });
  // Typed again until React has hydrated the field: before that the form counts nobody and the button stays off.
  await expect(async () => {
    await page.getByRole('textbox', { name: 'Work email' }).fill(email);
    await expect(create).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await page.getByRole('radio', { name: /^Hiring owner/ }).check();
  await page.getByRole('checkbox', { name: 'Applied AI Engineer', exact: true }).check();
  await create.click();
  await page
    .getByRole('dialog', { name: 'Preview: add 1 person as Hiring owner' })
    .getByRole('button', { name: 'Create invitation link' })
    .click();
  const field = page.getByRole('textbox', { name: `Invitation link for ${email}`, exact: true });
  await expect(field).toHaveValue(/\/invite\?token=[^&]+$/);
  return field.inputValue();
}

test('Scenarios: create a link, another email cannot use it, a new link replaces it, the invitee joins once', async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow(); // Three people in three pages.
  const email = `hassan.link.${Date.now()}@example.com`;
  await openMembers(page);
  const first = await createLink(page, email);
  await expectAccessible(page);
  expect(first).not.toContain(email.split('@')[0]);
  await expect(
    page.getByText('1 invitation link made. Each link is shown only now. Send it yourself.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to Team' }).click();
  await expect(row(page, email).getByRole('cell').first()).toContainText('Invited by you');

  // Another email cannot use the link.
  const rami = await browser.newPage({ baseURL: baseURL ?? '' });
  await signIn(rami, { email: `rami.other.${Date.now()}@example.com` });
  // The accept page says so at once, with "Sign out" and no "Join".
  await rami.goto(first);
  await expect(rami.getByRole('button', { name: 'Join Demo Hiring Co' })).toHaveCount(0);
  await expect(
    rami.getByText(
      'This invitation was sent to another email address. Sign out, then open the link again and sign in with the address it was sent to.',
    ),
  ).toBeVisible();
  await rami.close();

  // A lost link is replaced and the old one stops working.
  await row(page, email).getByRole('button', { name: 'Make a new link for h***@example.com' }).click();
  const field = page.getByRole('textbox', { name: 'Invitation link', exact: true });
  await expect(field).toHaveValue(/\/invite\?token=/);
  const second = await field.inputValue();
  expect(second).not.toBe(first);

  const invitee = await browser.newPage({ baseURL: baseURL ?? '' });
  await invitee.goto(first);
  await expect(invitee.getByText(INVALID)).toBeVisible();

  // The invitee joins with the matching email; the link is then spent.
  await signIn(invitee, { email });
  await invitee.goto(second);
  await invitee.getByRole('button', { name: 'Join Demo Hiring Co' }).click();
  // AIV-P2-217: a new member lands on the welcome step.
  await expect(invitee).toHaveURL(/\/invite\/welcome$/);
  await expect(invitee.getByRole('heading', { level: 1, name: /^You are in/ })).toBeVisible();
  await invitee.goto(second);
  await expect(invitee.getByText(INVALID)).toBeVisible();
  await invitee.close();

  await page.reload();
  await expect(row(page, email).getByRole('cell')).toHaveText([
    new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    'Hiring owner',
    'Applied AI Engineer',
    // Their last-active time is written without being waited for, so it may not be there yet.
    /^(Today |Not yet$)/,
    '',
  ]);
});
