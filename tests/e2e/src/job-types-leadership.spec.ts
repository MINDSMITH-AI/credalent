import { expect, test } from '@playwright/test';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// AIV-P1-483 J1: the leadership job types, published by the e2e global setup as Pia does in the console
// (tools/seed/src/job-types.ts), are offered in Add a job with their "Evidence that counts" line. That publishing is
// versioned and audited, and that existing jobs keep their version, is tests/integration catalogue-leadership.test.ts;
// that a leadership description drafts leadership competencies is the jobs.draftCompetencies eval set.

const TYPES = [
  ['Engineering management', 'incident reviews you led'],
  ['Product owner', 'testable acceptance criteria'],
  ['Product and technology leadership', 'strategy documents'],
] as const;

for (const theme of themes) {
  test(`Scenario Outline: The new job types are offered (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: 'mira@example.com' });
    await page.goto('/app/jobs/new');
    const type = page.getByLabel('Job type');
    await hydrated(type);
    for (const [label, evidence] of TYPES) {
      await type.selectOption({ label });
      const hint = page.getByText(/^The job type sets which kinds of work count as evidence\./);
      await expect(hint).toContainText('Evidence that counts:');
      await expect(hint).toContainText(evidence);
    }
    await expectAccessible(page);
  });
}
