// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { FilesRead } from './FilesRead.tsx';

// AIV-P1-193: the profile's "Files read" line and its disclosure of the paths. Synthetic repository and paths.
afterEach(cleanup);

const PATHS = [
  'tests/e2e/flow-3.spec.ts',
  'tests/e2e/flow-7.spec.ts',
  'tests/e2e/flow-1.spec.ts',
  'tests/e2e/flow-9.spec.ts',
];

it('Scenario: the profile shows "Files read: 4 of 9 eligible, at commit a1b2c3d", the paths in a disclosure reached by keyboard', async () => {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <FilesRead
        repositories={[
          {
            sourceId: 's1',
            repository: 'checkout-e2e',
            commit: 'a1b2c3d',
            competencies: [{ competencyId: 'c1', name: 'Test automation design', read: PATHS, eligible: 9 }],
          },
        ]}
      />
    </IntlProvider>,
  );
  expect(screen.getByRole('region', { name: 'Files read' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Files read' })).toBeTruthy();
  expect(screen.getByText('checkout-e2e')).toBeTruthy();
  const summary = screen.getByText('Files read: 4 of 9 eligible, at commit a1b2c3d');
  const details = summary.closest('details');
  expect(details?.open).toBe(false);
  await userEvent.tab();
  expect(document.activeElement).toBe(summary);
  // jsdom has no keyboard toggle for <summary>; Enter in a real browser: tests/e2e/src/files-read.spec.ts.
  await userEvent.click(summary);
  expect(details?.open).toBe(true);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(PATHS);
});

it('Scenario: Nothing eligible is a gap, not a low level', async () => {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <FilesRead
        repositories={[
          {
            sourceId: 's2',
            repository: 'cart-service',
            commit: 'e4f5a6b',
            competencies: [
              { competencyId: 'c1', name: 'Test automation design', read: [], eligible: 0 },
              { competencyId: 'c2', name: 'API testing', read: [], eligible: 3 },
            ],
          },
        ]}
      />
    </IntlProvider>,
  );
  expect(screen.getByText('No test files of the candidate’s own were found in this repository.')).toBeTruthy();
  // Eligible files the caps left unread: the line, with no empty disclosure.
  expect(screen.getByText('Files read: 0 of 3 eligible, at commit e4f5a6b').closest('details')).toBeNull();
});
