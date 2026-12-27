// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { BusinessPage } from '../domain/shown.ts';
import { BusinessFrame } from './BusinessFrame.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const line = (page: BusinessPage) => {
  render(
    <IntlProvider {...intl}>
      <BusinessFrame page={page} tabs={['home', 'sales', 'whatIf']} real examples={false}>
        <p>Figures</p>
      </BusinessFrame>
    </IntlProvider>,
  );
  const under = screen.getByRole('heading', { level: 1 }).nextElementSibling?.textContent ?? null;
  cleanup();
  return under;
};

// AIV-P1-764: no line that only says what the page is; a figure's basis and what the page changes stay.
it('says only what Sales rests on and what What if changes, under the title', () => {
  expect(line('home')).toBeNull();
  expect(line('sales')).toBe('Amounts are before VAT.');
  expect(line('whatIf')).toBe('Nothing here changes a real price.');
});
