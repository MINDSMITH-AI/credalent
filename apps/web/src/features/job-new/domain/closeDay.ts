import { sortableLocalTime } from '@credalent/i18n';
import type { DetailsValues } from './jobNew.ts';

// The day applications close (AIV-P1-775): read from the description's own words, and whether it has passed. Pure.

// The jobs module's APPLICATIONS_TIME_ZONE: the browser may not import it (AIV-P2-235), so a test holds them equal.
export const CLOSING_TIME_ZONE = 'Asia/Dubai';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b`;
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
// Every run of space is bounded, so no pattern here can backtrack for long.
// Named months and ISO days only: 03/04/2027 could be either way round, so it is not read.
const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|${DAY}\s{1,3}${MONTH},?\s{1,3}\d{4}|${MONTH}\s{1,3}${DAY},?\s{1,3}\d{4})`;
// Anything that names a day or a month of a year, readable or not: a second one on the line means do not guess.
const ANY_DATE = String.raw`\d{4}-\d{1,2}-\d{1,2}|\b\d{1,2}/\d{1,2}(?:/\d{2,4})?|\b\d{1,2}[.-]\d{1,2}[.-]\d{2,4}|\b${DAY}\s{1,3}(?:of\s{1,3})?${MONTH}|\b${MONTH}\s{1,3}(?:${DAY}\b|\d{4})`;
const CLOSING = String.raw`(?<!\bnot\s{1,3}(?:the\s{1,3}|an?\s{1,3})?)\b(?:applications?\s{1,3}(?:will\s{1,3})?(?:close[sd]?|closing(?:\s{1,3}date)?|deadline)|closing\s{1,3}date|deadline\s{1,3}for\s{1,3}applications?|apply\s{1,3}by)\b`;
// All that may stand between those words and the day.
const BETWEEN = String.raw`(?:\s{0,3}(?::|-|is\b|on\b|the\b|for\s{1,3}applications\b|(?:mon|tues|wednes|thurs|fri|satur|sun)day\b,?)){0,4}\s{0,3}`;

// Words that say a day has been replaced, on the closing line itself or on a later note about it.
const REPLACED = /\b(?:previous(?:ly)?|old|original(?:ly)?|extended|reopened)\b/i;
const ABOUT_CLOSING = /\b(?:clos(?:e[sd]?|ing|ure)|deadline|extended)\b/i;

const isoOf = (date: string): string | null => {
  let iso = date;
  if (!/^\d{4}-/.test(date)) {
    const month =
      MONTHS.indexOf(/[a-z]{3}/i.exec(date.replace(/\d+(?:st|nd|rd|th)/i, ''))?.[0].toLowerCase() ?? '') + 1;
    const [day, year] = date.match(/\d+/g) ?? [];
    iso = `${year}-${String(month).padStart(2, '0')}-${day?.padStart(2, '0')}`;
  }
  // "31 Feb" is no day.
  const at = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === iso ? iso : null;
};

const matches = (text: string, pattern: string) => [...text.matchAll(new RegExp(pattern, 'gi'))];
const daysIn = (text: string, pattern: string) => [
  ...new Set(matches(text, pattern).flatMap((match) => isoOf(match[1] ?? '') ?? [])),
];

const dates = (line: string) => matches(line, ANY_DATE).length;

/**
 * The details with the day applications close, when the description says it in so many words ("applications close on
 * 31 Jan 2027"); that day is then not also a start date. Two different days, another date on the same line, or no full
 * date fill nothing: a missed day is typed by hand, a guessed one closes the job.
 * shortcut: English phrases and this code, not the model; give `jobs.extractDetails` a field for it (a new prompt
 * version with its eval) when recruiters write it other ways.
 */
export function withCloseDay<T extends Partial<DetailsValues>>(values: T, description: string): T {
  const closing = String.raw`${CLOSING}${BETWEEN}\b(${DATE})`;
  const all = description.split('\n');
  const lines = all.filter((line) => daysIn(line, closing).length > 0);
  if (lines.some((line) => REPLACED.test(line) || dates(line) > 1)) return values;
  // A correction on another line: the old day must not be taken for the new one.
  if (all.some((line) => !lines.includes(line) && ABOUT_CLOSING.test(line) && dates(line) > 0)) return values;
  const found = [...new Set(lines.flatMap((line) => daysIn(line, closing)))];
  const [day] = found;
  if (!day || found.length > 1) return values;
  const next = { ...values, applicationsCloseOn: day };
  if (daysIn(next.startDate ?? '', String.raw`\b(${DATE})`).includes(day)) delete next.startDate;
  return next;
}

/** A close day before today: applications would already be closed (they run to the end of their day). */
export const closeDayPassed = (day: string, now: Date) =>
  day !== '' && day < sortableLocalTime(now, CLOSING_TIME_ZONE).slice(0, 10);
