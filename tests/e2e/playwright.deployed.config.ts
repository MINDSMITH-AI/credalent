import { defineConfig, devices } from '@playwright/test';

// AIV-P2-034: J0 to J4 against a deployed environment (Azure dev) with real Entra sign-in. No web server, no seed and no
// database: it needs only the browser, the app's URL and one synthetic recruiter account (docs/runbooks/pilot-gate-run.md).
const baseURL = process.env['E2E_BASE_URL'];
if (!baseURL) throw new Error('Set E2E_BASE_URL to the deployed web app, e.g. https://<web fqdn>.');

/** The signed-in session, written by the setup project and never uploaded (the workflow uploads only the report). */
export const authFile = '.auth/recruiter.json';

const signedIn = {
  baseURL,
  storageState: authFile,
  trace: 'retain-on-failure',
  screenshot: 'only-on-failure',
  ...devices['Desktop Chrome'],
} as const;

export default defineConfig({
  testDir: 'deployed',
  forbidOnly: true,
  workers: 1,
  timeout: 180_000,
  // AIV-P1-123 flake policy (README): one retry; a spec that passes only on it is listed and ticketed, never skipped.
  retries: 1,
  // The HTML report is the recorded run; the workflow uploads it, not test-results. The JSON is read by
  // infra/scripts/notify-failure.mjs and never uploaded.
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'results.json' }]],
  projects: [
    // The password is typed here, so nothing is recorded: no trace, no screenshot.
    {
      name: 'sign-in',
      testMatch: /sign-in\.setup\.ts$/,
      use: { baseURL, trace: 'off', screenshot: 'off', video: 'off', ...devices['Desktop Chrome'] },
    },
    // Read-only (dev-journeys.yml runs only this project). The next two write data and spend AI calls: test only.
    { name: 'journeys', testMatch: /\.deployed\.spec\.ts$/, dependencies: ['sign-in'], use: signedIn },
    // The test stage (AIV-P1-123): a job, its rubric, CVs and the seeded ranking, tagged @deployed.
    { name: 'stage', testMatch: /\.stage\.spec\.ts$/, dependencies: ['sign-in'], use: signedIn },
    // The nightly pilot journey, tagged @journey.
    { name: 'nightly', testMatch: /\.journey\.spec\.ts$/, dependencies: ['sign-in'], use: signedIn },
  ],
});
