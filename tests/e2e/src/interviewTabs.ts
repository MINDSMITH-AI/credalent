import { expect, type Locator, type Page } from '@playwright/test';

const TABS = ['All', 'Today', 'Upcoming', 'To schedule', 'Scorecards due', 'Completed', 'Cancelled'];

/** Opens the global Interviews list's tab that holds `name` (AIV-P1-713: the list is split by tab, which depends on the day). */
export async function tabWith(page: Page, name: string): Promise<Locator> {
  for (const tab of TABS) {
    const radio = page.getByRole('radio', { name: new RegExp(`^${tab}`) });
    if ((await radio.count()) === 0) continue;
    await expect(async () => {
      await radio.click({ force: true });
      await expect(radio).toBeChecked({ timeout: 1000 });
    }).toPass();
    const row = page.getByRole('row').filter({ hasText: name });
    if ((await row.count()) > 0) return row;
  }
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  return page.getByRole('row').filter({ hasText: name });
}
