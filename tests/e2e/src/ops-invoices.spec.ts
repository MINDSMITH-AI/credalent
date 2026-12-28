import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signInOperator } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P5-046 to AIV-P5-051: finance bills a customer. The browser, the server, the PDF renderer with its fonts and the
// database are needed together here; money, numbers, undo, credit notes, refusals and isolation are proven in
// tests/integration/src/invoices.test.ts, and the form's states in InvoiceClient.test.tsx. Synthetic names only.
test('J0: finance fills in the details, writes an invoice and sends it with its PDF', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const customer = `Gulf Talent ${stamp}`;
  const { workspaceId } = await approvedWorkspace(`creator-${stamp}@example.com`, customer);
  await signInOperator(page, PIA);

  await page.goto('/ops/billing/settings');
  await page.getByLabel('Legal name').fill('Credalent Example FZ-LLC');
  await page.getByLabel('Address').fill('Example Tower, Dubai');
  await page.getByLabel('TRN').fill('100 2345 6789 0003');
  await page.getByLabel('Bank account name').fill('Credalent Example FZ-LLC');
  await page.getByLabel('IBAN').fill('AE07 0331 2345 6789 0123 456');
  await page.getByLabel('Email for questions about invoices').fill('billing@example.com');
  await page.getByLabel('Reason for the change').fill('First entry of our details');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Finance settings saved.' })).toBeVisible();

  await page.goto(`/ops/billing/details/${workspaceId}`);
  await page.getByLabel('Legal name').fill(customer);
  await page.getByLabel('Billing address').fill('Office 1204, Example Tower, Dubai');
  await page.getByLabel('Billing contact', { exact: true }).fill('Maya Haddad');
  await page.getByLabel('Billing contact’s email').fill('finance@gulftalent.example.com');
  await page.getByLabel('Reason for the change').fill('Given by the customer');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Billing details saved.' })).toBeVisible();

  await page.goto('/ops/billing/invoices/new');
  await choose(page.getByLabel('Customer', { exact: true }), { label: customer });
  await page.getByRole('button', { name: 'Open the draft' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Draft invoice' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a line' }).click();
  await page.getByLabel('Description').fill('Onboarding workshop');
  await page.getByLabel('Unit price (AED, before VAT)').fill('500');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Total due');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Send to billing contact' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send this invoice?' });
  await expect(dialog).toContainText('Maya Haddad at finance@gulftalent.example.com');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^CR-INV-\d{4}-\d{4}$/ })).toBeVisible();
  const number = await page.getByRole('heading', { level: 1 }).innerText();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${number}.pdf`);

  await page.goto('/ops/billing/invoices?status=sent');
  await expect(page.getByRole('row', { name: new RegExp(number) })).toContainText(customer);

  // Stored: the number, the total with VAT, the PDF, one email, and the send in the platform log.
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [stored] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`select status, (subtotal_minor + vat_minor)::int as total, substr(pdf, 1, 4) = '%PDF'::bytea as pdf,
        (select count(*)::int from notifications.message where template = 'invoice') as emails
        from billing.invoice where number = ${number}`),
    );
    expect(stored).toEqual({ status: 'sent', total: 52_500, pdf: true, emails: 1 });
    const sends = await createAudit(db).listPlatformNews(['invoice.sent'], new Date(Number(stamp)));
    expect(sends).toHaveLength(1);
  } finally {
    await db.$client.end();
  }
});
