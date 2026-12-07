import { parseCalendarParams, type CalendarParams } from '../domain/calendar.ts';

/**
 * Keeps the calendar in the URL without a server round trip, as the Jobs page keeps its filter. The change starts from
 * the address itself, not the last render, so two quick presses on "Next" are two steps. The list needs no parameter.
 */
export function replaceCalendarInUrl(change: (now: CalendarParams) => Partial<CalendarParams>) {
  const url = new URL(window.location.href);
  const now = parseCalendarParams(url.searchParams);
  const { calendar, show, date } = { ...now, ...change(now) };
  url.search = '';
  if (calendar) {
    url.searchParams.set('view', 'calendar');
    if (show) url.searchParams.set('show', show);
    if (date) url.searchParams.set('date', date);
  }
  window.history.replaceState(null, '', url);
}

/** Focuses an entry's own keyboard stop, found anew: the grid may have redrawn it since it was chosen. */
export const focusEntry = (id: string) =>
  document
    .querySelector(`[data-entry="${CSS.escape(id)}"]`)
    ?.closest<HTMLElement>('[tabindex]')
    ?.focus();
