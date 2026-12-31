// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CalendarView } from '../domain/calendar.ts';
import { CalendarSection } from './CalendarSection.tsx';

vi.mock('next/dynamic', () => ({ default: () => () => null }));

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const empty = {
  ready: true,
  show: 'week',
  next: null,
  selected: null,
  chosen: null,
  bookedId: null,
  untimed: [],
  waiting: [],
  due: [],
  grid: { shown: [], first: '2026-12-07', last: '2026-12-11' },
  now: new Date('2026-12-08T06:00:00.000Z'),
  timeZone: 'Asia/Dubai',
} as unknown as CalendarView;

describe('Scenario: one empty message (AIV-P1-787, F104)', () => {
  it('says once that nothing is booked: no empty-week line and no "Selected" card under it', () => {
    render(
      <IntlProvider {...intl}>
        <CalendarSection view={empty} schedule={null} selectedId="selected" />
      </IntlProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Nothing booked ahead' })).toBeTruthy();
    expect(screen.queryByText('No interviews this week.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Selected' })).toBeNull();
  });
});
