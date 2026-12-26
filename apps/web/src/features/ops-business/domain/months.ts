// Calendar months as `YYYY-MM` and days as `YYYY-MM-DD`, compared as text. Pure.

export const monthOf = (day: string) => day.slice(0, 7);

/** The month `n` months after `month`; negative goes back. */
export function addMonths(month: string, n: number): string {
  const [year = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** The `count` months up to and with `month`, oldest first. */
export const monthsTo = (month: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => addMonths(month, i - count + 1));

/** The day a month's figures are read on: its last day, or today while it runs. */
export function closingDay(month: string, today: string): string {
  const [year = 0, m = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return last < today ? last : today;
}

/** Whole days from `from` to `to`. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
