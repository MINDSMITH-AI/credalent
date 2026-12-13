import { expect, test } from '@playwright/test';
import { expectAccessible, focusInView } from './gallery.ts';

// AIV-P1-095: the root 404 and error pages. Signed out: neither needs a session, and neither shows an id, path or
// error text.
test('Scenario: An unknown address shows a proper 404', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('no-such-page');
  await expectAccessible(page);
  // Keyboard path (AIV-P1-346): the skip link first, then "Sign in" (signed out), in view; Enter follows it.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeFocused();
  expect(await focusInView(page)).toBe('visible');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in/);
});

// /dev/crash throws while rendering (development only, like the gallery).
test('Scenario: A crash shows a safe error page', async ({ page }) => {
  await page.goto('/dev/crash?email=sara@example.com');
  await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong on our side' })).toBeVisible();
  // AIV-P1-347: the code, the way on and, when the server gave a digest, the reference to quote.
  await expect(page.getByRole('link', { name: 'Go to Credalent' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('crash-page-secret-text');
  // A query string never reaches the page.
  await expect(page.locator('body')).not.toContainText('sara@example.com');
  // AIV-P1-347: the logo, never indexed, and the reference line only ever carries an opaque digest.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const reference = page.getByText(/^Reference /);
  if (await reference.count()) await expect(reference).toHaveText(/^Reference [A-Za-z0-9]{1,32}$/);
  await expectAccessible(page);
  // The dev-tools overlay takes the first Tab, so the button is focused directly and checked to be in view.
  await page.getByRole('button', { name: 'Try again' }).focus();
  expect(await focusInView(page)).toBe('visible');
  // Next 16 passes `retry`: it asks the server for the page again (which crashes again here).
  const again = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/dev/crash' && request.headers()['rsc'] === '1',
  );
  await page.keyboard.press('Enter');
  await again;
});
