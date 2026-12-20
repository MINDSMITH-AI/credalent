import { expect, type Locator } from '@playwright/test';
import { hydrated } from './gallery.ts';

type Choice = string | { label?: string; index?: number };

/**
 * Pick an option of a Select or ToolbarSelect: open its button, then press the option (what a person does; the list
 * is a Radix listbox, so Playwright's `selectOption` no longer applies). A bare string matches the option's value or
 * its text, as `selectOption` did.
 */
export async function choose(select: Locator, choice: Choice): Promise<void> {
  // A click before React is on the button is lost, and the list never opens (candidate sign-up after the tenant page).
  await hydrated(select);
  await select.click();
  const options = select.page().getByRole('listbox').getByRole('option');
  const byValue = (value: string) =>
    options.and(select.page().locator(`[data-value="${value.replaceAll('"', '\\"')}"]`));
  const item =
    typeof choice === 'string'
      ? ((await byValue(choice).count()) > 0 ? byValue(choice) : options.getByText(choice, { exact: true })).first()
      : choice.index !== undefined
        ? options.nth(choice.index)
        : choice.label === ''
          ? byValue('')
          : options.getByText(choice.label ?? '', { exact: true }).first();
  await item.click();
  // Radix puts focus back on the button a tick after the list closes; a step that moves focus first would lose it.
  await expect(select).toBeFocused();
}

/** The real `<select>` behind a Select's button (hidden from people; the last one, after Radix's own copy in a form): what a form posts and which option is chosen. */
export const nativeOf = (select: Locator): Locator => select.locator('xpath=following-sibling::select[last()]');
