// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HireCard } from '../domain/desk.ts';
import { DeskKpis } from './DeskKpis.tsx';

// AIV-P1-506: the desk's cards under the assistant strip. Synthetic figures only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (hires: HireCard | null, coverage = { backed: 6, claim: 3, unknown: 1, assessed: 4 }, onRetry = vi.fn()) =>
  render(
    <IntlProvider {...intl}>
      <DeskKpis needsYou={2} oldest={3} coverage={coverage} hires={hires} onRetry={onRetry} />
    </IntlProvider>,
  );
const none = { basis: 'not_yet_available', value: null } as const;

describe('Scenario: Interviews per hire shows its basis, or not yet available', () => {
  it('says "Not yet available" with no figure and no chart before a hire has completed', () => {
    show({ status: 'ready', before: { basis: 'baseline', value: 18 }, now: none, target: none });
    expect(screen.getByText('Interviews per hire')).toBeTruthy();
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThan(0);
    expect(screen.queryByText('Before 18')).toBeNull();
  });

  it("AIV-P2-220: a recruiter in a group reads the card as her group's jobs, with or without a figure", () => {
    const before = { basis: 'baseline', value: 18 } as const;
    show({ status: 'ready', before, now: none, target: none, groupJobsOnly: true });
    expect(screen.getByText('Interviews per hire, your group’s jobs')).toBeTruthy();
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThan(0);
    cleanup();
    show({ status: 'ready', before, now: { basis: 'observed', value: 4 }, target: before, groupJobsOnly: true });
    expect(screen.getByText('Interviews per hire, your group’s jobs')).toBeTruthy();
    expect(screen.queryByText('Interviews per hire')).toBeNull();
  });

  it('draws Before, Now and Target, each with its own basis, "about" for an illustrative baseline', () => {
    show({
      status: 'ready',
      before: { basis: 'baseline', value: 18, note: 'illustrative_baseline' },
      now: { basis: 'observed', value: 12.34, note: 'small_sample' },
      target: { basis: 'baseline', value: 13.5 },
    });
    const rows = screen.getAllByRole('listitem').filter((li) => /^(Before|Now|Target)/.test(li.textContent ?? ''));
    expect(rows.map((r) => r.textContent)).toEqual([
      'Before about 18Baselineillustrative typical figure, not your own history',
      'Now 12.3ObservedSmall sample',
      'Target 13.5Set from baseline',
    ]);
    expect(within(rows[1] as HTMLElement).queryByText('Baseline')).toBeNull();
  });

  it('says why with a Note when the read failed, and "Try again" reads the desk again', async () => {
    const onRetry = vi.fn();
    show({ status: 'error' }, undefined, onRetry);
    expect(screen.getByText('We could not load interviews per hire. Try again.').closest('p')?.textContent).toBe(
      'Not loaded. We could not load interviews per hire. Try again.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('Scenario: Competencies backed counts claims as zero', () => {
  it('shares only the backed scores and names every count in the Mix', () => {
    show(null);
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByRole('img', { name: '6 backed, 3 claim, 1 unknown' })).toBeTruthy();
  });
});
