// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BusinessFrame } from './BusinessFrame.tsx';

let path = '/ops/business';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (at: string) => {
  path = at;
  render(
    <IntlProvider {...intl}>
      <BusinessFrame tabs={['home', 'sales', 'whatIf']}>
        <p>Figures</p>
      </BusinessFrame>
    </IntlProvider>,
  );
};
const header = () => document.querySelector('[data-page-header]') as HTMLElement;

// AIV-P1-770. jsdom has no layout: the shell keeps `data-page-header` in place (styles.css), so the tabs must be in it.
// SAFETY: mutation check: drew the tabs after the PageHeader -> this test failed
it('keeps the tabs in the header that stays, marks the open one, and shows no example note', () => {
  show('/ops/business/sales');
  const tabs = within(header()).getByRole('navigation', { name: 'Business' });
  expect(
    within(tabs)
      .getAllByRole('link', { current: 'page' })
      .map((link) => link.textContent),
  ).toEqual(['Sales']);
  expect(within(tabs).getByRole('link', { name: 'What if' }).getAttribute('href')).toBe('/ops/business/what-if');
  expect(screen.queryByText(/example/i)).toBeNull();
});

// AIV-P1-764: no line that only says what the page is. AIV-P1-770: the line is under the header, so no tab row moves.
it.each([
  ['/ops/business', 'My business', null],
  ['/ops/business/sales', 'Sales', 'Amounts are before VAT.'],
  ['/ops/business/what-if', 'What if', 'Nothing here changes a real price.'],
])('%s says only what a figure rests on or what the page changes, below the header', (at, title, line) => {
  show(at);
  expect(within(header()).getByRole('heading', { level: 1 }).textContent).toBe(title);
  const next = header().nextElementSibling?.textContent;
  expect(next).toBe(line ?? 'Figures');
});
