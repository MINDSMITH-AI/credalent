import { expect, test as setup, type Locator } from '@playwright/test';
import { authFile } from '../playwright.deployed.config.ts';

// AIV-P2-034: signs in once through the real Entra tenant as the synthetic recruiter named by E2E_RECRUITER_EMAIL and
// E2E_RECRUITER_PASSWORD, with tracing off (the config), and saves the session for the journeys project.
// shortcut: the Microsoft sign-in page is driven by role and label and has not met the live tenant yet; fix the
// locators here on the first run if the page differs.
const email = process.env['E2E_RECRUITER_EMAIL'];
const password = process.env['E2E_RECRUITER_PASSWORD'];

setup('sign in through Entra', async ({ page }) => {
  expect(email && password, 'E2E_RECRUITER_EMAIL and E2E_RECRUITER_PASSWORD are not set').toBeTruthy();
  await page.goto('/sign-in');
  // Credalent's own first step (AIV-P1-531): the email decides the route and goes to the tenant as its login hint (its own box is then prefilled).
  await page.getByLabel('Email', { exact: true }).fill(email ?? '');
  await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
  // Credalent's own Email box also matches the tenant's locator below, so leave this page first.
  await page.waitForURL(/ciamlogin\.com|\/signup/, { timeout: 60_000 });
  // An address with no Credalent user yet goes to /signup, whose "Continue with email" opens the same tenant page.
  const signUp = page.getByRole('link', { name: 'Continue with email', exact: true });
  // The box is named by the branding's placeholder (infra/scripts/entra-branding/apply.sh, usernameHintText).
  const tenantBox = page.getByRole('textbox', { name: /email|you@company\.com/i });
  const passwordBox = page.getByLabel(/password/i);
  // The host, path and the first words of the page, addresses masked: what the tenant showed instead of what we wait for.
  const seen = async (what: string) => {
    const text = (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    )
      .replace(/\S+@\S+/g, '<email>')
      .replace(/\s+/g, ' ')
      .slice(0, 300);
    const at = new URL(page.url());
    return new Error(`no ${what}: ${at.host}${at.pathname}: "${text}"`);
  };
  const appears = async (what: string, ...ones: Locator[]) => {
    try {
      await ones
        .reduce((any, one) => any.or(one))
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: 60_000 });
    } catch {
      throw await seen(what);
    }
  };
  // The tenant shows its email step, or goes straight to the password when it was given the address as a hint.
  await appears('tenant sign-in step', tenantBox, signUp, passwordBox);
  if (await signUp.isVisible()) {
    await signUp.click();
    await appears('tenant sign-in step after sign-up', tenantBox, passwordBox);
  }
  if (!(await passwordBox.isVisible())) {
    await tenantBox.fill(email ?? '');
    await page.getByRole('button', { name: /^(next|continue)$/i }).click();
    await appears('password box after the email step', passwordBox);
  }
  await passwordBox.fill(password ?? '');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  // "Stay signed in?" appears only for some tenant settings.
  await page
    .getByRole('button', { name: /^no$/i })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForURL(/\/app(\/|$)/, { timeout: 60_000 });
  // The reseeded demo is one of the recruiter's workspaces (ADR-009 point 4), and sign-in opens the oldest if none is
  // active: a recruiter who owns another workspace would land there and see no seeded jobs. The pointer is server-side.
  await page.getByRole('main').waitFor(); // the shell is drawn, so a missing switcher means one workspace
  const switcher = page.getByRole('button', { name: /^Switch workspace: / });
  if (await switcher.isVisible()) {
    await switcher.click();
    const demo = page.getByRole('menuitemradio', { name: /^Meridian Talent · / });
    await expect(
      demo,
      'Meridian Talent is not among the signed-in recruiter workspaces: is SEED_ADMIN_EMAILS this email?',
    ).toBeVisible();
    if ((await demo.getAttribute('aria-checked')) !== 'true') {
      await demo.click();
      await expect(page.getByRole('button', { name: 'Switch workspace: Meridian Talent' })).toBeVisible();
    }
  } else {
    // One workspace: its name is plain text in the top bar, and it must be the demo.
    const demoName = page.getByText('Meridian Talent', { exact: true }).first();
    if (
      !(await demoName.waitFor({ timeout: 5_000 }).then(
        () => true,
        () => false,
      ))
    ) {
      // The path and first heading only (never an address), so the log says whether the account has a workspace at all.
      const heading = await page
        .getByRole('main')
        .getByRole('heading')
        .first()
        .innerText({ timeout: 5_000 })
        .catch(() => 'none');
      throw new Error(
        `the signed-in recruiter does not see Meridian Talent: page ${new URL(page.url()).pathname}, heading "${heading}". Is SEED_ADMIN_EMAILS this email?`,
      );
    }
  }
  await page.context().storageState({ path: authFile });
});
