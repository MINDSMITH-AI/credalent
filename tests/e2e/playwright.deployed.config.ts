import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// AIV-P2-034: J0 to J4 against a deployed environment (Azure dev) with real Entra sign-in. No web server, no seed and no
// database: it needs only the browser, the app's URL and one synthetic recruiter account (docs/runbooks/pilot-gate-run.md).
const baseURL = process.env['E2E_BASE_URL'];
if (!baseURL) throw new Error('Set E2E_BASE_URL to the deployed web app, e.g. https://<web fqdn>.');

/** The signed-in session, written by the setup project and never uploaded. */
export const authFile = '.auth/recruiter.json';

// No project records a trace, screenshot or video: the HTML report would copy them into the uploaded artifact, and a trace holds
// the 30-day session cookie and the recruiter's address (deployed-config.test.mjs). Debug a failure locally with a trace there.
const signedIn = {
  baseURL,
  storageState: authFile,
  trace: 'off',
  screenshot: 'off',
  video: 'off',
  ...devices['Desktop Chrome'],
} as const;

export default defineConfig({
  testDir: 'deployed',
  forbidOnly: true,
  workers: 1,
  timeout: 180_000,
  // AIV-P1-123 flake policy (docs/runbooks/pilot-gate-run.md): one retry; a spec that passes only on it is listed and ticketed, never skipped.
  retries: 1,
  // On CI Playwright adds the last commit (its people's names and emails) and, on a pull request, the diff to the report. The
  // commit's hash and link stay.
  captureGitInfo: { commit: false, diff: false },
  // The workflow uploads the HTML report only, never test-results or .auth. The JSON is read by
  // infra/scripts/notify-failure.mjs and never uploaded.
  // Hides the address and password the sign-in types. First, because a reporter may write an event as it arrives (an error outside
  // a test, the list on a terminal), before a later one could change it.
  reporter: [
    [join(import.meta.dirname, 'hide-sign-in-values.ts')],
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'results.json' }],
  ],
  projects: [
    // The password is typed here, so nothing is recorded, and it never retries: a wrong password costs one Entra attempt.
    {
      name: 'sign-in',
      testMatch: /sign-in\.setup\.ts$/,
      retries: 0,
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
