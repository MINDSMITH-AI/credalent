// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { NumbersSection } from './NumbersSection.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// Vbar throws in development when it is given a value it must refuse; the gallery crashed every page in CI once it did.
it('draws the numeric gallery without Vbar refusing its sample values', () => {
  const { container } = render(
    <IntlProvider {...intl}>
      <NumbersSection />
    </IntlProvider>,
  );
  expect(container.querySelectorAll('ul.items-end > li')).toHaveLength(4);
});
