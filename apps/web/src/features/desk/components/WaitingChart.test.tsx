// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WaitingChart, bucketOf } from './WaitingChart.tsx';

// Owner, 15 Dec 2026: how long things have waited, in four buckets of days.

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (ages: number[]) =>
  render(
    <IntlProvider {...intl}>
      <WaitingChart ages={ages} />
    </IntlProvider>,
  );

describe('Scenario: How long things have waited', () => {
  // SAFETY: mutation check: bucket edge 7 -> 8 in bucketOf -> failed
  it('puts each age in its bucket: up to 2, 3 to 7, 8 to 30, over 30 days', () => {
    expect([0, 2, 3, 7, 8, 30, 31, 44].map(bucketOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('names each bucket in words and prints its count, and draws nothing with nothing waiting', () => {
    show([1, 5, 6, 44]);
    const counts = Object.fromEntries(
      ['Up to 2 days', '3 to 7 days', '8 to 30 days', 'Over 30 days'].map((label) => [
        label,
        screen.getByText(label).closest('li')?.querySelector('b')?.textContent,
      ]),
    );
    expect(counts).toEqual({ 'Up to 2 days': '1', '3 to 7 days': '2', '8 to 30 days': '0', 'Over 30 days': '1' });
    cleanup();
    expect(show([]).container.textContent).toBe('');
  });
});
