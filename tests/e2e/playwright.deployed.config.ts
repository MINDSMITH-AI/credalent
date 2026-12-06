import { defineConfig, devices } from '@playwright/test';

// AIV-P2-034: J0 to J4 against a deployed environment (Azure dev) with real Entra sign-in. No web server, no seed and no
// database: it needs only the browser, the app's URL and one synthetic recruiter account (docs/runbooks/pilot-gate-run.md).
const baseURL = process.env['E2E_BASE_URL'];
if (!baseURL) throw new Error('Set E2E_BASE_URL to the deployed web app, e.g. https://<web fqdn>.');

export default defineConfig({
  testDir: 'deployed',
  forbidOnly: true,
  workers: 1,
  timeout: 180_000,
  // The HTML report and the traces are the recorded run; the workflow uploads both.
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'on', screenshot: 'on', ...devices['Desktop Chrome'] },
});
