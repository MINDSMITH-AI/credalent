import { expect, test } from '@playwright/test';
import { signInOperator } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, PIA } from './workspaces.ts';

// AIV-P5-063: an operator finds a workspace from the top bar of a console page, by keyboard. Who may find what is proven
// in operator.test.ts; the box's states, and that an email or a phone number is never sent, in ConsoleSearch.test.tsx;
// that the term is never logged in searchConsole.test.ts. Synthetic names only.

test('J0: the operator searches from the audit log and opens a workspace, the term never in a URL', async ({
  page,
}) => {
  // Letters for the run's number: seven digits or more would read as a phone number, which is looked up nowhere.
  const stamp = `${Date.now()}`.replace(/\d/g, (digit) => 'abcdefghij'.charAt(Number(digit)));
  const name = `Searchable Agency (example) ${stamp}`;
  const { workspaceId } = await approvedWorkspace(`omar.agency+search-${stamp}@example.com`, name);
  await signInOperator(page, PIA);
  await page.goto('/ops/audit');
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));

  const box = page.getByRole('searchbox', { name: 'Search workspaces, people and requests' });
  await box.focus();
  await page.keyboard.type(stamp);
  const found = page.getByRole('listbox', { name: 'Search results' }).getByRole('option', { name });
  await expect(found).toBeVisible();
  await expectAccessible(page);
  expect(page.url()).toContain('/ops/audit');
  await page.keyboard.press('ArrowDown');
  await expect(found).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(`/ops/workspaces/${workspaceId}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  expect(urls.filter((url) => url.includes(stamp))).toEqual([]);
});
