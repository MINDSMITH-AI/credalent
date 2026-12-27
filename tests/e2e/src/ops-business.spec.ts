import { sql } from 'drizzle-orm';
import { createDb } from '@credalent/db/client';
import { expect, test } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { PIA } from './workspaces.ts';

// AIV-P2-223: an Owner opens Business from the menu, types a month's figures and sees them on the page. The sums are
// domain/*.test.ts, the fields and errors monthForm.test.ts, who may save operator.test.ts and
// tests/integration/src/ops-business.test.ts. No lower layer joins the menu, the form, the action and the stored row.

test("an Owner enters a month's costs and bank balance, and the page and the audit log hold them", async ({ page }) => {
  await signInOperator(page, PIA);
  await page.goto('/ops');
  await page.getByRole('navigation', { name: 'Operations' }).getByRole('link', { name: 'Business' }).click();
  await page.getByRole('navigation', { name: 'Business' }).getByRole('link', { name: 'Profit and cash' }).click();

  await page.getByRole('button', { name: 'Enter a month’s figures' }).click();
  const dialog = page.getByRole('dialog', { name: 'A month’s figures' });
  const costs = dialog.getByRole('group', { name: 'Costs' });
  for (const field of await costs.getByRole('textbox').all()) await field.fill('1000');
  await dialog.getByRole('textbox', { name: 'Bank balance' }).fill('1240000');
  await dialog.getByRole('textbox', { name: 'Reason for this change' }).fill('First month of real figures');
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByText('1.24 M')).toBeVisible();
  await expect(page.getByRole('table', { name: 'All costs' })).toContainText('AED 6,000');
  await expectAccessible(page);

  const db = createDb(databaseUrl, { max: 1 });
  try {
    expect(
      await db.execute(
        sql`select costs->>'product' as product, bank_minor::text as bank, example from ops.business_month`,
      ),
    ).toEqual([{ product: '100000', bank: '124000000', example: false }]);
  } finally {
    await db.$client.end();
  }

  await page.goto('/ops/audit');
  await expect(page.getByRole('cell', { name: 'Business month saved', exact: true })).toBeVisible();
});
