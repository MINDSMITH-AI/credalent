import { parseCalendarParams, type CalendarParams } from '../domain/calendar.ts';

/**
 * Keeps the calendar in the URL without a server round trip, as the Jobs page keeps its filter. The change starts from
 * the address itself, not the last render, so two quick presses on "Next" are two steps.
 */
export function replaceCalendarInUrl(change: (now: CalendarParams) => Partial<CalendarParams>) {
  const url = new URL(window.location.href);
  const now = parseCalendarParams(url.searchParams);
  const { show, date } = { ...now, ...change(now) };
  url.search = '';
  if (show) url.searchParams.set('show', show);
  if (date) url.searchParams.set('date', date);
  window.history.replaceState(null, '', url);
}

export const SELECTED_ID = 'selected-interview';

/** Moves focus to "Selected", which shows what was just saved; false when it is not on the page. */
export function focusSelected(): boolean {
  const selected = document.getElementById(SELECTED_ID);
  selected?.focus();
  return Boolean(selected);
}
