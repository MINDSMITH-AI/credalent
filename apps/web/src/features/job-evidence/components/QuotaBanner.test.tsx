/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { QuotaBanner } from './QuotaBanner.tsx';

afterEach(cleanup);

describe('QuotaBanner (AIV-P5-045)', () => {
  it('says new work waits and reads "Not inspected yet", that nothing assessed changes, and names no price', async () => {
    const { container } = render(
      <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
        <QuotaBanner />
      </IntlProvider>,
    );
    expect(screen.getByText('Waiting')).toBeTruthy();
    expect(screen.getByText(/New work waits and shows “Not inspected yet”/)).toBeTruthy();
    expect(screen.getByText(/Nothing already assessed changes/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/AED|upgrade/i);
    const found = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
  });
});
