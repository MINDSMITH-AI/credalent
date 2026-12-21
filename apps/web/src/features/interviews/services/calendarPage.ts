import { parseCalendarParams, type CalendarParams } from '../domain/calendar.ts';

/**
 * Keeps the calendar in the URL without a server round trip, as the Jobs page keeps its filter. The change starts from
 * the address itself, not the last render, so two quick presses on "Next" are two steps.
 */
export function replaceCalendarInUrl(change: (now: CalendarParams) => Partial<CalendarParams>) {
  const url = new URL(window.location.href);
  const now = parseCalendarParams(url.searchParams);
  const { show, date } = { ...now, ...change(now) };
  // The tab and filters (AIV-P1-713) stay as they are.
  url.searchParams.delete('show');
  url.searchParams.delete('date');
  if (show) url.searchParams.set('show', show);
  if (date) url.searchParams.set('date', date);
  window.history.replaceState(null, '', url);
}

/** Sets (or, with null, removes) one tab or filter key in the URL. Callers pass ids and fixed values only: never a search. */
export function replaceParamInUrl(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  window.history.replaceState(null, '', url);
}

/** Removes every filter key (the tab and calendar stay). */
export function clearFiltersInUrl(keys: readonly string[]) {
  const url = new URL(window.location.href);
  for (const key of keys) url.searchParams.delete(key);
  window.history.replaceState(null, '', url);
}

export const SELECTED_ID = 'selected-interview';

/** Moves focus to "Selected", which shows what was just saved; false when it is not on the page. */
export function focusSelected(): boolean {
  const selected = document.getElementById(SELECTED_ID);
  selected?.focus();
  return Boolean(selected);
}
