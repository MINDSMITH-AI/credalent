import { expect } from '@playwright/test';
import { test } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// AIV-P1-493: headers, sign-in pages and titles fit who is reading. Pilot mode off (the main project).

test('Scenario: a signed-in recruiter sees a way back to the desk', async ({ recruiter: page }) => {
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Go to your desk' })).toHaveAttribute('href', '/app');
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  await expect(header.getByRole('link', { name: 'Create workspace' })).toHaveCount(0);
});

test('Scenario: a visitor sees Sign in, and can open the hiring walkthrough', async ({ anonymous: page }) => {
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  const tour = page.getByRole('button', { name: 'See how it works' });
  await hydrated(tour);
  await tour.click();
  await expect(page.getByRole('dialog').getByText('Define what matters')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour).toBeFocused();
});

test('Scenario: the candidate sign-in is clearly the candidate’s', async ({ anonymous: page }) => {
  await page.goto('/candidates/sign-in');
  await expect(page).toHaveTitle('Candidate sign-in · Credalent');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to your candidate account' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Credalent' }).first()).toHaveAttribute(
    'href',
    '/candidates',
  );
  await expect(page.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('href', '/jobs');
  await expectAccessible(page);
});

for (const [path, title] of [
  ['/jobs', 'Jobs · Credalent'],
  ['/candidates/signup', 'Create free account · Credalent'],
  ['/jobs/does-not-exist', 'Job not found · Credalent'],
] as const) {
  test(`Scenario: ${path} has the title "${title}"`, async ({ anonymous: page }) => {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
  });
}

test('Scenario: the old candidate jobs path redirects permanently', async ({ request }) => {
  const response = await request.get('/candidates/jobs', { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(new URL(response.headers()['location'] ?? '', 'http://x').pathname).toBe('/jobs');
});

test('Scenario: recruiter signup offers Google as well as email', async ({ anonymous: page }) => {
  await page.goto('/signup');
  await expect(page.getByRole('link', { name: 'Continue with email' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expectAccessible(page);
});

for (const theme of themes) {
  test(`Scenario: the desk link and the candidate Jobs link work by keyboard on a phone, ${theme}`, async ({
    recruiter: page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Menu' }).click();
    const desk = page.getByRole('banner').getByRole('link', { name: 'Go to your desk' });
    await desk.focus();
    await expect(desk).toBeFocused();
    await expectAccessible(page);
    await page.goto('/candidates/sign-in');
    const jobs = page.getByRole('link', { name: 'Jobs', exact: true });
    await jobs.focus();
    await expect(jobs).toBeFocused();
    await expectAccessible(page);
  });
}
