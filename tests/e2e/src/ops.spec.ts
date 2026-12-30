import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { OPENED_COOKIE, signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P2-035 (ADR-012): the operator console at /ops. playwright.config.ts sets PLATFORM_OPERATOR_EMAILS to
// "pia.platform@example.com,Theo.Platform@example.com" (the Background). Who is refused (and the empty list) is
// apps/web/src/server/operator.test.ts and app/(ops)/ops/layout.test.tsx. Synthetic people only (docs/00-product/personas.md).

const PIA = 'pia.platform@example.com';
// The mocked tenant (playwright.config.ts): the sign-in sends it the typed email as `login_hint`, as the real tenant gets
// it (owner decision, 15 Dec 2026). Every other request URL must still hold no email.
const TENANT_ORIGIN = 'http://localhost:3299';
const cookie = async (context: BrowserContext, name: string) => (await context.cookies()).find((c) => c.name === name);

async function expectConsole(page: Page) {
  // AIV-P1-390 (D-24): the heading is the page's own name, not the sidebar's; the operator is named once, under the avatar.
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Signed in as a Credalent operator.')).toHaveCount(0);
  await expect(page).toHaveTitle('Credalent operations');
}

// AIV-P2-058: where an operator lands. Pia is listed and belongs to no workspace (seed.ts).
// SAFETY: mutation check: removed the isPlatformOperator redirect from the /app layout -> this test failed
// (create-workspace page)
test('Scenario: An operator signs in and lands on the console', async ({ page, context }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await signIn(page, { email: PIA, fresh: true });
  await expect(page).toHaveURL(/\/ops$/);
  await expectConsole(page);
  // AIV-P2-052: who is acting: her name (the mock tenant names her "pia.platform") and her email, above Sign out,
  // under the avatar; never a list of operators (Theo is not shown), and never in the title or the URL.
  const nav = page.getByRole('navigation', { name: 'Operations' });
  const avatar = page.getByRole('button', { name: /^Your account, signed in as/ });
  await hydrated(avatar);
  await avatar.click();
  const account = page.getByRole('dialog', { name: /^Your account, signed in as/ });
  await expect(account).toContainText('pia.platform');
  await expect(account).toContainText(PIA);
  await expect(account).not.toContainText(/theo\.platform/i);
  await page.keyboard.press('Escape');
  await expect(account).toBeHidden();
  await expect(page).not.toHaveTitle(/example\.com/);
  // The server action recorded "ops.console_opened" and marked this session with her opaque user id (no email).
  await expect.poll(async () => (await cookie(context, OPENED_COOKIE))?.value).toMatch(/^[0-9a-f-]{36}$/);
  expect(await cookie(context, OPENED_COOKIE)).toMatchObject({ httpOnly: true, secure: true, path: '/' });
  await expectAccessible(page);
  // AIV-P5-023, one step: System health draws from the real database, names Payments "Not yet available" and passes axe
  // in light (dark is the sweep's). Its figures are tests/integration/src/ops-health.test.ts.
  await nav.getByRole('link', { name: 'System health' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'System health' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Payments' })).toContainText('Not yet available');
  await expect(page.getByRole('listitem').filter({ hasText: 'CVs waiting to be read' })).toBeVisible();
  await expectAccessible(page);
  // AIV-P2-201, one step: Team lists the operator team, her own row marked, from the stored team and identity rows.
  await nav.getByRole('link', { name: 'Team' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'The platform team' })).toContainText('pia.platform (you)');
  // AIV-P2-202, one step: invite a person and see the row. Sending is on here, so the email is queued in the same
  // transaction and no link is shown; who may invite whom and the link's rules are tests/integration/src/ops-team.test.ts.
  await page.getByRole('link', { name: 'Add people' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add people to your team' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Work email' }).fill('zain.invited@example.com');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await page
    .getByRole('dialog', { name: 'Invite 1 person as Sales?' })
    .getByRole('button', { name: 'Send invitation' })
    .click();
  await expect(page.getByRole('status')).toContainText('1 invitation sent.');
  await page.getByRole('link', { name: 'Back to the team' }).click();
  const invited = page.getByRole('row', { name: /zain\.invited@example\.com/ });
  await expect(invited).toContainText('Invited by pia.platform');
  await expect(invited).toContainText('Sales');
  await expect(invited).toContainText('Not joined yet');
  // AIV-P2-204, one step: "See everyone" on a seeded workspace lists its people from the stored members and identity
  // rows. Who may open it, what is read and the two sends are operator.test.ts and tests/integration company-people.
  await nav.getByRole('link', { name: 'Workspaces' }).click();
  const search = page.getByRole('searchbox', { name: 'Search by workspace name' });
  await hydrated(search);
  await search.fill('Draft Studio');
  await search.press('Enter');
  await page
    .getByRole('row', { name: /Draft Studio/ })
    .getByRole('link')
    .click();
  await page.getByRole('link', { name: 'See everyone in Draft Studio' }).click();
  // AIV-P2-245: the company's one page, on its People tab.
  await expect(page.getByRole('heading', { level: 1, name: 'Draft Studio' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'People', exact: true })).toHaveAttribute('aria-current', 'page');
  const mira = page.getByRole('row', { name: /mira@example\.com/ });
  await expect(mira).toContainText('Owner');
  await expect(mira).toContainText('Used');
  await expect(mira.getByRole('button', { name: 'Help to sign in: mira' })).toBeVisible();
  expect(
    urls
      .filter((url) => new URL(url).origin !== TENANT_ORIGIN)
      .filter((url) => /pia\.platform|example\.com/i.test(decodeURIComponent(url))),
  ).toEqual([]);
  // AIV-P1-759: "Sign out" is under the avatar, and ends the session.
  await hydrated(avatar);
  await avatar.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/ops');
  await expect(page).toHaveURL(/\/sign-in\?/);
});
