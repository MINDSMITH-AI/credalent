import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, hydrated } from './gallery.ts';

// J7 step 1: the website hero (AIV-P5-001).

const scoreName = 'Backed score 72, up to 85 if her open claim holds';
const card = (page: Page) => page.locator('.mk-card');
// The backed number alone, not the caption beside it.
const count = (page: Page) => card(page).getByRole('img').locator('b');

// SAFETY: mutation check: removed aria-label={l.scoreName} from the score -> this test failed (no img with that name)
// AIV-P1-328 (D-23): the arc animates, the number never counts: it reads 72 before, during and after the intro.
test('Scenario: Only the arc animates; the score reads its final value under one unchanging name', async ({ page }) => {
  // A short phone screen puts the card well below the fold, so the intro always waits for the scroll: no race.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/');
  // Hydrated and waiting below the fold; scrolling earlier would show the final card before the intro could start.
  await expect(card(page)).toHaveAttribute('data-stage', 'ready');
  await expect(count(page)).toHaveText('72');
  await card(page).scrollIntoViewIfNeeded();
  const score = page.getByRole('img', { name: scoreName });
  await expect(card(page)).toHaveAttribute('data-stage', 'play');
  await expect(count(page)).toHaveText('72');
  await expect(score).toHaveAccessibleName(scoreName);
  await expect(card(page).getByText('Backed by evidence')).toBeVisible();
  await expect(card(page).getByText('Up to 85 if claims hold')).toBeVisible();
  await expect(card(page).locator('mark')).toContainText('148 of 171 test cases');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  // SAFETY: mutation check: removed the reducedMotion guard in playsIntro -> this test failed (score read 0)
  test('Scenario: Reduced motion shows the final state', async ({ page }) => {
    await page.goto('/');
    const score = page.getByRole('img', { name: scoreName });
    await expect(score).toBeVisible();
    await expect(count(page)).toHaveText('72', { timeout: 500 });
    await expect(card(page)).toHaveAttribute('data-stage', 'final');
  });
});

test('Scenario: The demo person is labelled synthetic', async ({ page }) => {
  await page.goto('/');
  await expect(card(page).getByText('Sample', { exact: true })).toBeVisible();
  const inspect = card(page).getByRole('button', { name: 'View evidence' });
  await hydrated(inspect);
  await inspect.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Illustrative candidate, synthetic data.')).toBeVisible();
  await expect(dialog.getByText('72 backed by evidence · up to 85 if her open claim holds')).toBeVisible();
  await expect(dialog.getByText('hessa.credalent.example/checkout-e2e')).toBeVisible();
  await expect(dialog.getByText('How did you decide which checkout risks to test first?')).toBeVisible();
});

test('Scenario: Calls to action', async ({ page }) => {
  await page.goto('/');
  // Where sign-up leads is signup.spec.ts (AIV-P1-059).
  const createLinks = page.getByRole('link', { name: 'Create your workspace' });
  // The hero and the pilot band.
  await expect(createLinks).toHaveCount(2);
  for (const link of await createLinks.all()) await expect(link).toHaveAttribute('href', '/signup');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('the header keyboard path reaches every link in order', async ({ page }) => {
  await page.goto('/');
  const names = [
    'Skip to content',
    'Credalent home',
    'How it works',
    'Job families',
    'Why trust it',
    'For candidates',
    'Sign in',
  ];
  for (const name of names) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name, exact: true }).first()).toBeFocused();
  }
});

// SAFETY: mutation check: removed tabIndex={-1} from the How it works heading -> this test failed (focus stayed on the link)
test('Scenario: The header anchor scrolls here and moves focus to the heading', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'How it works' }).click();
  const heading = page.getByRole('heading', { level: 2, name: 'From job brief to shortlist.' });
  await expect(heading).toBeFocused();
});

// J7 step 3: "Tell us the role you need" (AIV-P5-014). That the team inbox gets one email, the limit of five an hour and
// the honeypot are tests/integration/src/role-family-request.test.ts, on PostgreSQL.

const requestButton = (page: Page) => page.getByRole('button', { name: 'Tell us the role you need' });
/** A fresh synthetic address per run: the local database keeps every request, and five an hour is the limit. */
const visitor = () => `nadia.rahman+${Date.now()}@example.com`;

/** Opens the form by keyboard, once React has hydrated the button. */
async function openRequest(page: Page) {
  await page.goto('/');
  const button = requestButton(page);
  await button.scrollIntoViewIfNeeded();
  await hydrated(button);
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Tell us the role you need' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Scenario: Requesting a role family, by keyboard', async ({ page }) => {
  const dialog = await openRequest(page);
  await expect(dialog.getByLabel('Your name')).toBeFocused();
  await page.keyboard.type('Nadia Rahman');
  await page.keyboard.press('Tab');
  await page.keyboard.type(visitor());
  await page.keyboard.press('Tab');
  await page.keyboard.type('Actuarial analyst');
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Anything we should know')).toBeFocused();
  // The honeypot is no Tab stop: the next one is Send.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeFocused();
  await page.keyboard.press('Enter');
  // Focus moves to the thanks, which replaced the Send button that had it.
  await expect(dialog.getByText('Thanks. We will reply within two working days.')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(requestButton(page)).toBeFocused();
});

test('Scenario: Validation: sending without a work email says so, and keeps what was typed', async ({ page }) => {
  const dialog = await openRequest(page);
  await dialog.getByLabel('Your name').fill('Nadia Rahman');
  await dialog.getByLabel('Job').fill('Actuarial analyst');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Enter a valid email address.')).toBeVisible();
  await expect(dialog.getByLabel('Work email')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByLabel('Job')).toHaveValue('Actuarial analyst');
});

test('the whole website passes axe once every section has revealed', async ({ page }) => {
  await page.goto('/');
  // Scroll through every reveal, so axe checks each section's colours at full opacity, not skipped at 0.
  for (const reveal of await page.locator('.mk-reveal').all()) {
    await reveal.scrollIntoViewIfNeeded();
    await expect(reveal).toHaveCSS('opacity', '1');
  }
  await expectAccessible(page);
});
