import { test as setup } from '@playwright/test';
import { localAuthFile } from './playwright.deployed-local.config.ts';
import { signIn } from './src/auth.ts';

// AIV-P1-123: the local stand-in for deployed/sign-in.setup.ts: the seeded recruiter (tools/seed cast RECRUITER, an admin
// of the demo workspace) signs in through the mocked tenant, and the session is saved for the journeys and stage projects.
setup('sign in through the mocked tenant', async ({ page }) => {
  await signIn(page, { email: 'ap@example.com', name: 'Ayesha Perera' });
  await page.waitForURL(/\/app/);
  await page.context().storageState({ path: localAuthFile });
});
