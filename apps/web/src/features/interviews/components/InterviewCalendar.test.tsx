// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarView } from '../domain/calendar.ts';
import InterviewCalendar, { type InterviewCalendarProps } from './InterviewCalendar.tsx';

// AIV-P1-311: what the calendar asks of FullCalendar, and what each press or drop asks of the page. The library itself
// draws and drags, so it is faked and its callbacks are called with what it would pass. Synthetic cast only.
type Props = {
  timeZone: string;
  eventInteractive: boolean;
  droppable: boolean;
  events: { id?: string; start?: string; startEditable?: boolean; extendedProps?: object }[];
  eventContent: (info: object) => ReactNode;
  eventDrop: (info: object) => void;
  drop: (info: object) => void;
  dateClick: (info: object) => void;
  eventClick: (info: object) => void;
};
const library = vi.hoisted(() => ({ props: undefined as unknown }));
const given = () => library.props as Props;
vi.mock('@fullcalendar/react', () => ({
  default: (props: object) => {
    library.props = props;
    return null;
  },
  useCalendarController: () => ({ changeView: () => {}, gotoDate: () => {} }),
}));
vi.mock('@fullcalendar/react/interaction', () => ({
  default: {},
  Draggable: class {
    destroy() {}
  },
}));

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  library.props = undefined;
});

const scheduled = { id: 'i-arjun', candidate: 'Arjun Menon', status: 'scheduled' };
const view = {
  date: '2026-11-16',
  timeZone: 'Asia/Dubai',
  now: new Date('2026-11-16T05:40:00.000Z'),
  show: 'week',
  firstDay: 1,
  grid: { hiddenDays: [0, 6], start: '08:00', end: '18:00', stack: 2 },
  entries: [
    {
      id: 'i-arjun',
      start: '2026-11-18T09:00:00.000Z',
      end: '2026-11-18T09:45:00.000Z',
      status: 'scheduled',
      look: 'upcoming',
      rows: [scheduled],
    },
  ],
  finding: null,
  selected: null,
  bookedId: null,
} as unknown as CalendarView;

const show = (schedule: InterviewCalendarProps['schedule'], onSelect = vi.fn(), of = view) =>
  render(
    <IntlProvider {...intl}>
      <InterviewCalendar
        view={of}
        schedule={schedule}
        onSelect={onSelect}
        onMore={() => {}}
        queue={{ current: document.createElement('div') }}
      />
    </IntlProvider>,
  );
const actions = () => ({ onSlot: vi.fn(), onEmpty: vi.fn(), onDropPerson: vi.fn(), onMove: vi.fn() });

describe('InterviewCalendar', () => {
  // SAFETY: mutation check: timeZone="local" on FullCalendar -> this test failed
  it('draws in the workspace time zone, not the browser’s, with entries reachable by keyboard', () => {
    show(actions());
    expect(given().timeZone).toBe('Asia/Dubai');
    expect(given().eventInteractive).toBe(true);
    expect(given().droppable).toBe(true);
  });

  // SAFETY: mutation check: dropped revert() from eventDrop (the calendar keeps the dragged time) -> this test failed
  // The browser test this replaced recorded "eventDrop saved the new time itself": that cannot be written here, the
  // calendar is handed no save action, only onMove (CalendarSection passes the dialog's onOpen).
  it('a dragged interview goes back, and only the dialog is asked for, at the time in the workspace time zone', () => {
    const schedule = actions();
    show(schedule);
    const revert = vi.fn();
    given().eventDrop({ event: { id: 'i-arjun', start: new Date('2026-11-19T05:00:00.000Z') }, revert });
    expect(revert).toHaveBeenCalledOnce();
    expect(schedule.onMove).toHaveBeenCalledExactlyOnceWith(scheduled, { date: '2026-11-19', time: '09:00' });
  });

  it('a dropped person and a pressed empty time open the dialog with that time; a past one does nothing', () => {
    const schedule = actions();
    const onSelect = vi.fn();
    show(schedule, onSelect);
    const draggedEl = document.createElement('div');
    draggedEl.dataset['person'] = 'i-anjali';
    given().drop({ draggedEl, date: new Date('2026-11-19T07:00:00.000Z'), allDay: false });
    expect(schedule.onDropPerson).toHaveBeenCalledExactlyOnceWith('i-anjali', { date: '2026-11-19', time: '11:00' });
    given().dateClick({ date: new Date('2026-11-20T07:00:00.000Z'), allDay: false });
    given().dateClick({ date: new Date('2026-11-13T07:00:00.000Z'), allDay: false });
    expect(schedule.onEmpty).toHaveBeenCalledExactlyOnceWith({ date: '2026-11-20', time: '11:00' });
    given().eventClick({ event: { id: 'i-arjun', extendedProps: { face: {} } } });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('i-arjun');
  });

  // AIV-P1-314 Scenario: Three interviews at one time
  it.each([
    ['i-maria', 'Maria Santos', 'beside "+1": its time is for a screen reader only', false, true],
    ['i-maria', 'Maria Santos', 'dragged from there: the time it would be dropped at shows', true, false],
    ['i-daniel', 'Daniel Novak', 'alone at its time: the time shows', false, false],
  ])('%s shows %s with the state’s icon and word; %s', (id, name, _, isMirror, hidden) => {
    const [arjun] = view.entries;
    const at = (entryId: string, candidate: string, start: string, end: string) => ({
      ...arjun,
      id: entryId,
      start,
      end,
      rows: [{ candidate }],
    });
    const entries = [
      at('i-maria', 'Maria Santos', '2026-11-18T06:00:00.000Z', '2026-11-18T06:45:00.000Z'),
      at('i-karim', 'Karim Nasser', '2026-11-18T06:00:00.000Z', '2026-11-18T06:45:00.000Z'),
      at('i-tarek', 'Tarek Mansour', '2026-11-18T06:00:00.000Z', '2026-11-18T06:45:00.000Z'),
      at('i-daniel', 'Daniel Novak', '2026-11-18T10:00:00.000Z', '2026-11-18T10:45:00.000Z'),
    ];
    show(null, undefined, { ...view, entries } as unknown as CalendarView);
    const event = given().events.find((e) => e.id === id);
    render(
      <IntlProvider {...intl}>
        {given().eventContent({ event: { ...event, start: new Date(event?.start ?? '') }, isMirror })}
      </IntlProvider>,
    );
    expect(screen.getByText(/\d\d:00/).classList.contains('sr-only')).toBe(hidden);
    expect(screen.getByText(name).closest('.sr-only')).toBeNull();
    expect(screen.getByText('Later').parentElement?.querySelector('svg')).toBeTruthy();
  });

  it('a member who cannot schedule can drag and drop nothing', () => {
    show(null);
    expect(given().droppable).toBe(false);
    expect(given().events[0]?.startEditable).toBe(false);
  });
});
