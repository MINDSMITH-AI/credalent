import { createTranslator } from 'use-intl/core';
import { zoneLabel } from './zone.ts';
import en from '../messages/en.json' with { type: 'json' };

// Adding a language (Arabic, AIV-P5-007) is its locale here plus messages/<locale>.json; components do not change.
const locales = ['en'] as const;
export type Locale = (typeof locales)[number];
export type Messages = typeof en;
export type Money = { amountMinor: number; currency: string };

export const defaultLocale: Locale = 'en';
export const defaultTimeZone = 'Asia/Dubai';

// The only date and time tokens (AIV-P1-353). Messages name them ("{at, date, weekday} {at, date, dayMonth}", "{at, time,
// clock}"); an ICU skeleton ("::dMMM") in a message fails packages/i18n/test/copy.test.ts. A date reads "Tue 8 Dec"
// (weekday + dayMonth; en-AE puts a comma after a weekday that no single token can drop), "8 December 2026" (fullDate)
// and, on candidate-facing pages and emails, "Tuesday 8 December" (weekdayLong + dayMonthLong). A time is "10:30"
// (clock) and is always followed by its zone label, see formatDateTime.
export const formats = {
  dateTime: {
    weekday: { weekday: 'short' },
    weekdayLong: { weekday: 'long' },
    monthYear: { month: 'short', year: 'numeric' },
    dayMonth: { day: 'numeric', month: 'short' },
    dayMonthLong: { day: 'numeric', month: 'long' },
    fullDate: { day: 'numeric', month: 'long', year: 'numeric' },
    clock: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  },
} as const;

// shortcut: dates and numbers always use the UAE region, until workspaces carry a country (KSA becomes <lang>-SA).
const intlLocale = (locale: Locale) => `${locale}-AE`;

export { emptyValue, parseFullDate, sortableLocalTime, zoneLabel } from './zone.ts';

// Only Arabic among the planned languages is written right to left.
export const dir = (locale: string) => (new Intl.Locale(locale).language === 'ar' ? 'rtl' : 'ltr');

type Catalogue = { [key: string]: string | Catalogue };

/** Fills keys a locale lacks with English and warns with the key names only, never message values or user data. */
export function withEnglishFallback(locale: string, messages: Catalogue): Messages {
  const missing: string[] = [];
  const fill = (english: Catalogue, other: Catalogue, path: string): Catalogue =>
    Object.fromEntries(
      Object.entries(english).map(([key, value]) => {
        const found = other[key];
        if (typeof value === 'string') {
          if (typeof found !== 'string') missing.push(path + key);
          return [key, typeof found === 'string' ? found : value];
        }
        return [key, fill(value, typeof found === 'object' ? found : {}, `${path}${key}.`)];
      }),
    );
  const filled = fill(en, messages, '') as Messages;
  if (missing.length > 0) console.warn(`i18n: ${locale} falls back to English for ${missing.join(', ')}`);
  return filled;
}

/**
 * The one config for server t() and the client <IntlProvider {...await intlConfig(locale, timeZone)}>, so both print the
 * same text. The time zone is always explicit, never the machine's or the browser's (AGENTS.md 3.9).
 */
export async function intlConfig(locale: Locale, timeZone: string) {
  const catalogue = (await import(`../messages/${locale}.json`, { with: { type: 'json' } })) as { default: Catalogue };
  const all = withEnglishFallback(locale, catalogue.default);
  // Dev and test may run the model outside the UAE and keep sign-in directory data in Europe (ADR-011, ADR-017), so
  // their footer makes no residency claim (AIV-P1-454). Here, because every server t() and client provider reads this.
  const messages = ['dev', 'test'].includes(process.env['APP_ENV'] ?? '')
    ? { ...all, publicShell: { ...all.publicShell, footer: { ...all.publicShell.footer, residency: '' } } }
    : all;
  return { locale: intlLocale(locale), timeZone, formats, messages };
}

/** Server-side t() for pages, route handlers and email templates. */
export async function getTranslations(locale: Locale, timeZone: string) {
  return createTranslator(await intlConfig(locale, timeZone));
}

const dateFormat = (kind: keyof typeof formats.dateTime) => (value: Date, locale: Locale, timeZone: string) =>
  new Intl.DateTimeFormat(intlLocale(locale), { ...formats.dateTime[kind], timeZone }).format(value);
const formatWeekday = dateFormat('weekday');

/** "8 December 2026" */
export const formatDate = dateFormat('fullDate');
/** "Tue 8 Dec" */
export const formatDay = (value: Date, locale: Locale, timeZone: string) =>
  `${formatWeekday(value, locale, timeZone)} ${dateFormat('dayMonth')(value, locale, timeZone)}`;

/** "10:30" */
export const formatClock = dateFormat('clock');

/** "Thu 10 Dec, 10:30 Gulf time": a time always names its zone. */
export const formatDateTime = (value: Date, locale: Locale, timeZone: string) =>
  `${formatDay(value, locale, timeZone)}, ${formatClock(value, locale, timeZone)} ${zoneLabel(timeZone)}`;

/** Money is integer minor units (AGENTS.md 3.8); whole amounts print without decimals ("AED 49"). */
export function formatMoney({ amountMinor, currency }: Money, locale: Locale) {
  const format = new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    trailingZeroDisplay: 'stripIfInteger',
  });
  // shortcut: Intl display digits as the minor-unit exponent are right for AED/SAR/KWD/BHD/OMR; use an ISO 4217 minor-unit table when other currencies appear
  return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

/** As `formatMoney`, always with its minor units ("AED 1,450.00"): an invoice's column of amounts, where digits line up. */
export function formatExactMoney({ amountMinor, currency }: Money, locale: Locale) {
  const format = new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency });
  return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

/** The amount alone, for the upper end of a range ("AED 35,000 to 48,000"): same digits as formatMoney, no currency. */
export function formatAmount({ amountMinor, currency }: Money, locale: Locale) {
  const digits =
    new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return new Intl.NumberFormat(intlLocale(locale), {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
    trailingZeroDisplay: 'stripIfInteger',
  }).format(amountMinor / 10 ** digits);
}

/** A ratio from 0 to 1 ("0.71" prints "71%"). */
export const formatPercent = (ratio: number, locale: Locale) =>
  new Intl.NumberFormat(intlLocale(locale), { style: 'percent' }).format(ratio);
