// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import type { ReadingView } from '../domain/codeReading.ts';
import { CodeReadings } from './CodeReadings.tsx';

// Feature: The code reading on the candidate evidence profile (AIV-P1-195). Synthetic repository and code.
afterEach(cleanup);

const read: ReadingView = {
  sourceId: 's1',
  repository: 'checkout-e2e',
  state: 'read',
  level: 3,
  anchor: { level: 3, text: 'waits on conditions, no fixed sleeps' },
  standing: { strength: 'medium', provenance: 'submitted' },
  findings: [
    {
      key: 'f1',
      observation: 'Waits for the total to show.',
      file: 'checkout.spec.ts',
      startLine: 41,
      endLine: 44,
      href: 'https://github.com/hessa-demo/checkout-e2e/blob/a1b2c3d4/tests/checkout.spec.ts#L41-L44',
      excerpt: "await expect(total).toHaveText('AED 49.00');",
    },
  ],
  filesRead: 4,
  filesEligible: 9,
  commit: 'a1b2c3d',
  limit: 'Does not show whether the suite is stable in CI.',
};

const show = async (readings: ReadingView[]) =>
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <CodeReadings readings={readings} />
    </IntlProvider>,
  );

it('Scenario: the reading shows its basis, sources and limit, and the cited lines open at the commit by keyboard', async () => {
  const { container } = await show([read]);
  for (const text of [
    'Level 3 of 5',
    'Level 3 looks like: waits on conditions, no fixed sleeps',
    'Sent by the candidate',
    'Medium',
    'Files read: 4 of 9 eligible, at commit a1b2c3d',
    'Does not show whether the suite is stable in CI.',
    'An AI reading of the code, not a verified result. A person decides.',
  ])
    expect(container.textContent).toContain(text);
  expect(container.textContent).not.toMatch(/verified by|Confirmed by/);
  expect(container.querySelector('mark')?.textContent).toContain("toHaveText('AED 49.00')");
  const link = screen.getByRole('link', { name: /checkout\.spec\.ts, lines 41–44/ });
  expect([link.getAttribute('target'), link.getAttribute('rel')]).toEqual(['_blank', 'noopener noreferrer']);
  expect(link.getAttribute('href')).toMatch(/\/blob\/a1b2c3d4\/tests\/checkout\.spec\.ts#L41-L44$/);
  await userEvent.tab();
  expect(document.activeElement).toBe(link);
});

it('a Supporting reading counts as a claim, so its lines are not highlighted', async () => {
  const { container } = await show([
    { ...read, standing: { strength: 'supporting', provenance: 'submitted' } } as ReadingView,
  ]);
  expect(container.textContent).toContain("toHaveText('AED 49.00')");
  expect(container.querySelector('mark')).toBeNull();
});

it.each([
  ['failed', 'Code could not be read this time'],
  ['no_files', 'No test files of the candidate’s own were found in this repository.'],
  ['too_little', 'Too little code of the candidate’s own to judge a level.'],
  ['reading', 'Reading the code…'],
  ['budget', 'Not assessed: the daily AI budget was used up. It is read again after the budget resets.'],
] as const)('Scenario Outline: the %s state says so', async (state, copy) => {
  await show([{ sourceId: 's1', repository: 'checkout-e2e', state }]);
  expect(screen.getByText(copy)).toBeTruthy();
});

it('AIV-P1-194: a level 5 reading of Medium strength says it counts as 4; no other reading does', async () => {
  const capped = 'This level 5 reading counts as 4 in the score: an AI reading of code is at most Medium strength.';
  await show([{ ...read, level: 5 } as ReadingView]);
  expect(screen.getByText(capped)).toBeTruthy();
  cleanup();
  await show([read]);
  expect(screen.queryByText(capped)).toBeNull();
  cleanup();
  await show([{ ...read, level: 5, standing: { strength: 'supporting', provenance: 'submitted' } } as ReadingView]);
  expect(screen.queryByText(capped)).toBeNull();
});

it('a single cited line reads "line 44", never "lines 44–44"', async () => {
  const [finding] = read.state === 'read' ? read.findings : [];
  if (!finding) throw new Error('fixture');
  await show([{ ...read, findings: [{ ...finding, startLine: 44, endLine: 44 }] } as ReadingView]);
  expect(screen.getByRole('link', { name: /checkout\.spec\.ts, line 44/ })).toBeTruthy();
  expect(document.body.textContent).not.toContain('lines 44');
});
