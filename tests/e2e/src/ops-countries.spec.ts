import { countryNames } from '@credalent/billing';
import { createDb } from '@credalent/db/client';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { PIA } from './workspaces.ts';

// AIV-P5-074: the owner adds a country and later retires it at /ops/billing/countries. The browser's form, the server's
// own version check and the database's one-version-a-save are needed together here; the rules are proven in
// tests/integration/src/vat-master.test.ts, the states in CountriesClient.test.tsx. The UAE is never changed.
test('J0: the owner adds a country after a preview, retires it, and both are in the history', async ({ page }) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    // Nothing is ever deleted, so a reused local database needs a country no earlier run added.
    const used = new Set(
      (await db.execute<{ key: string }>(sql`select country_key as key from billing.vat_rule`)).map((r) => r.key),
    );
    const [key = '', country = ''] = Object.entries(countryNames()).find(([k]) => !used.has(k)) ?? [];
    await signInOperator(page, PIA);
    await page.goto('/ops/billing/countries');
    const row = page.getByRole('table', { name: 'Countries' }).getByRole('row').filter({ hasText: country });

    await page.getByRole('button', { name: 'Add a country' }).click();
    await page.getByLabel('Country code').fill(key);
    await page.getByLabel('Rate, %').fill('7.5');
    await page.getByLabel('Effective from').fill('2099-02-01');
    await page.getByLabel('Reason').fill('First customer there');
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(
      page.getByText(`Invoices dated from 1 February 2099 for customers in ${country} use it.`),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: `Saved. ${country}` })).toBeVisible();
    await expect(row).toContainText('Standard, 7.5%');
    await expect(row).toContainText('Scheduled');
    await expectAccessible(page);

    await page.getByRole('button', { name: `Retire ${country}` }).click();
    await page.getByLabel('Reason').fill('No customers there any more');
    await page.getByRole('button', { name: 'Preview' }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(row).toContainText('Retired');
    await expect(
      page.getByRole('table', { name: 'History' }).getByRole('row').filter({ hasText: country }),
    ).toHaveCount(2);

    // Stored: two versions, each with its reason in the platform log.
    const stored = await db.execute(sql`select r.rate_bp, r.retired, v.reason from billing.vat_rule r
      join billing.vat_version v using (version) where r.country_key = ${key} order by version`);
    expect([...stored]).toEqual([
      { rate_bp: 750, retired: false, reason: 'First customer there' },
      { rate_bp: 750, retired: true, reason: 'No customers there any more' },
    ]);
  } finally {
    await db.$client.end();
  }
});
