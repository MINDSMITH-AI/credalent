import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expect, test } from './csp.ts';
import { hydrated } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-312 with outbound email off, as in the pilot (the "unconfigured" app): the recruiter copies the link to choose a
// time, the candidate books through it, and My desk says so. No scorecard reminder is offered. Synthetic cast.
test('Scenario: Email is off: the link is copied, and the candidate books through it', async ({
  page,
  browser,
  baseURL,
  context,
}) => {
  const stamp = Date.now();
  const email = `alex+pick-link-${stamp}@example.com`;
  const created = await approvedWorkspace(email, `Pick link ${stamp}`);
  await jobWithInterview(created, { title: 'Senior AI Engineer', candidate: 'Huda Al Mansoori' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page, { email });
  await page.goto('/app/interviews');
  await hydrated(page.getByRole('radio', { name: 'List' }));
  await page.getByRole('button', { name: 'Find a time for Huda Al Mansoori' }).click();
  await page.getByRole('button', { name: 'Let Huda pick a time instead' }).click();
  const dialog = page.getByRole('dialog', { name: 'Let Huda pick a time' });
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog.getByText(/^Credalent does not send email here\./)).toBeVisible();
  await dialog.getByRole('button', { name: 'Make the link' }).click();
  const field = dialog.getByLabel('Link to choose a time');
  await expect(field).toBeFocused();
  await expectAccessibleInBothThemes(page);
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByText('Copied.')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(await field.inputValue());
  expect(link).toMatch(/\/pick\/[A-Za-z0-9_-]{43}$/);

  const candidate = await browser.newContext({ ...(baseURL && { baseURL }) });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(link);
    await hydrated(theirs.getByRole('radio').first());
    await theirs.getByRole('radio').first().check();
    await theirs.getByRole('button', { name: 'Book this time' }).click();
    await expect(theirs.getByText(/^Booked: /)).toBeVisible();
  } finally {
    await candidate.close();
  }
  await page.goto('/app');
  await expect(page.getByText('Huda Al Mansoori chose an interview time')).toBeVisible();
});
