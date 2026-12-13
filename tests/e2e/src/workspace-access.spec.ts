import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';

// AIV-P0-010: the recruiter app runs in the signed-in user's active workspace (seed.ts sets up the cast).

const noWorkspace = 'Create workspace';

// SAFETY: mutation check: made the /app no-workspace redirect to /ops unconditional (dropped isPlatformOperator,
// AIV-P2-058) -> this test failed (Huda, not an operator, landed on /ops)
test('a signed-in user with no workspace yet is told so, not shown a 404', async ({ page }) => {
  await signIn(page, { email: 'huda@example.com' });
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1, name: noWorkspace })).toBeVisible();
  await expect(
    page.getByText('Joining a team instead? Ask your workspace admin to add you to their workspace.'),
  ).toBeVisible();
});
