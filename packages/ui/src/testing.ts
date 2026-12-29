import { act, createEvent, fireEvent, screen, within } from '@testing-library/react';
// Both `userEvent.setup()` and the direct `userEvent` API fit.
type Pointer = { click: (element: Element) => Promise<unknown> };
type Typist = Pointer & { keyboard: (keys: string) => Promise<unknown> };

/** Component tests: open a `Select` or `ToolbarSelect` and pick the option whose value or text is `option`. */
export async function chooseOption(user: Pointer, select: HTMLElement, option: string): Promise<void> {
  await user.click(select);
  const items = within(await screen.findByRole('listbox')).getAllByRole('option');
  const item = items.find((o) => o.dataset.value === option || o.textContent?.trim() === option);
  if (!item) throw new Error(`No option "${option}" in the list`);
  await user.click(item);
}

/** The real `<select>` that holds a `Select`'s value and options (hidden from people); for asserting what a form posts. */
export function nativeSelect(select: HTMLElement): HTMLSelectElement {
  // The last one: inside a form Radix keeps an unnamed copy of its own before ours.
  const element = select.parentElement ? [...select.parentElement.querySelectorAll('select')].at(-1) : undefined;
  if (!element) throw new Error('Not a Select');
  return element;
}

/** Open a `Select` or `ToolbarSelect`, read the texts of its options, and close it again. */
export async function listedOptions(user: Typist, select: HTMLElement): Promise<string[]> {
  await user.click(select);
  const texts = within(await screen.findByRole('listbox'))
    .getAllByRole('option')
    .map((option) => option.textContent ?? '');
  await user.keyboard('{Escape}');
  return texts;
}

/** A tap as WebKit reports it: a touch press, then a click that counts itself as the first. */
export async function tap(target: Element, pointerType = 'touch'): Promise<void> {
  // jsdom would drop `pointerType` from an init, and reads `isPrimary` as false.
  const down = createEvent.pointerDown(target);
  Object.defineProperties(down, { pointerType: { value: pointerType }, isPrimary: { value: true } });
  fireEvent(target, down);
  fireEvent.click(target, { detail: 1 });
  // What the click started has answered before the next tap.
  await act(async () => {});
}

/** `it.each` cases for one gesture: the press that opens, and the one that then lands where the confirm appeared. */
export const doublePresses = [
  [
    'double click',
    async (opener: Element, confirm: () => Element) => {
      fireEvent.click(opener, { detail: 1 });
      fireEvent.click(confirm(), { detail: 2 });
    },
  ],
  [
    'double tap',
    async (opener: Element, confirm: () => Element) => {
      await tap(opener);
      await tap(confirm());
    },
  ],
] as const;
