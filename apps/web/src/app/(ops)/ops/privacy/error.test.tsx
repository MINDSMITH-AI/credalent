// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PrivacyError from './error.tsx';

vi.mock('@/features/status-page/hooks/useReportedError.ts', () => ({ useReportedError: () => {} }));
afterEach(cleanup);

// AIV-P5-018 "Scenario: Error".
it('says the deletion requests could not be loaded, with "Try again"', async () => {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <PrivacyError error={new Error('down')} retry={() => {}} />
    </IntlProvider>,
  );
  expect(screen.getByText('We could not load deletion requests. Try again.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});
