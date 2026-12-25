import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../messages/en.json' with { type: 'json' };
import {
  defaultTimeZone,
  dir,
  emptyValue,
  formatDate,
  formatDateTime,
  formatDay,
  parseFullDate,
  zoneLabel,
  formatAmount,
  formatMoney,
  formatPercent,
  getTranslations,
  withEnglishFallback,
} from '../src/index.ts';

afterEach(() => vi.restoreAllMocks());

describe('proficiency level words (AIV-P1-557)', () => {
  it.each([
    [1, 'Foundation (1 of 5)'],
    [2, 'Developing (2 of 5)'],
    [3, 'Proficient (3 of 5)'],
    [4, 'Advanced (4 of 5)'],
    [5, 'Expert (5 of 5)'],
  ])('proficiency.level with %i is "%s": the word always travels with the number', async (level, text) => {
    const t = await getTranslations('en', defaultTimeZone);
    expect(t('proficiency.level', { level })).toBe(text);
  });
});

describe('plurals and formats in en-AE', () => {
  it.each([
    [1, '1 evidence request sent'],
    [3, '3 evidence requests sent'],
  ])('evidence.requests.sent with %i is "%s"', async (count, text) => {
    const t = await getTranslations('en', defaultTimeZone);
    expect(t('evidence.requests.sent', { count })).toBe(text);
  });

  it('money.monthly with 49 is "AED 49 a month"', async () => {
    const t = await getTranslations('en', defaultTimeZone);
    expect(t('money.monthly', { amount: formatMoney({ amountMinor: 4900, currency: 'AED' }, 'en') })).toBe(
      'AED\u00a049 a month', // Intl keeps the currency and amount together with a no-break space
    );
  });

  it('date.short with 2026-11-18 is "18 Nov 2026", in the time zone given rather than the machine one', async () => {
    const lateEvening = new Date('2026-11-17T21:30:00Z'); // already 18 Nov in Dubai, still 17 Nov in UTC
    const t = await getTranslations('en', 'Asia/Dubai');
    expect(t('date.short', { value: lateEvening })).toBe('18 November 2026');
    expect(formatDate(lateEvening, 'en', 'Asia/Dubai')).toBe('18 November 2026');
    expect(formatDate(lateEvening, 'en', 'UTC')).toBe('17 November 2026');
  });

  it('three date tokens and one zone label, in the workspace zone', () => {
    const at = new Date('2026-12-10T06:30:00Z');
    expect(formatDay(at, 'en', 'Asia/Dubai')).toBe('Thu 10 Dec');
    expect(formatDate(at, 'en', 'Asia/Dubai')).toBe('10 December 2026');
    expect(formatDateTime(at, 'en', 'Asia/Dubai')).toBe('Thu 10 Dec, 10:30 Gulf time');
    expect(formatDateTime(at, 'en', 'Europe/London')).toBe('Thu 10 Dec, 06:30 London time');
    expect(zoneLabel('America/New_York')).toBe('New York time');
    expect(zoneLabel('UTC')).toBe('UTC');
    expect(emptyValue).toBe('—');
  });

  it('reads back a day typed as the full-date token, and nothing else', () => {
    expect(parseFullDate('8 December 2026')).toBe('2026-12-08');
    expect(parseFullDate(' 1 dec 2026 ')).toBe('2026-12-01');
    for (const text of ['31 February 2026', '8 Decembre 2026', '2026-12-08', '8/12/2026', ''])
      expect(parseFullDate(text), text).toBeNull();
  });

  it('money.monthlyRange reads "AED 35,000 to 48,000 a month" (a pay band, AIV-P3-005)', async () => {
    const t = await getTranslations('en', defaultTimeZone);
    const min = formatMoney({ amountMinor: 3_500_000, currency: 'AED' }, 'en');
    const max = formatAmount({ amountMinor: 4_800_000, currency: 'AED' }, 'en');
    expect(t('money.monthlyRange', { min, max })).toBe('AED\u00a035,000 to 48,000 a month');
    expect(formatAmount({ amountMinor: 4950, currency: 'AED' }, 'en')).toBe('49.50');
  });

  it('formats money with cents and percentages', () => {
    expect(formatMoney({ amountMinor: 4950, currency: 'AED' }, 'en')).toBe('AED\u00a049.50');
    expect(formatPercent(0.71, 'en')).toBe('71%');
  });
});

describe('typed keys', () => {
  it('a misspelt key is a type error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await getTranslations('en', defaultTimeZone);
    // SAFETY: mutation check: cast `messages` to Record<string, any> in getTranslations -> tsc failed on this unused @ts-expect-error
    // @ts-expect-error "sned" is not a key in messages/en.json
    expect(t('evidence.request.sned')).toBe('evidence.request.sned');
    expect(t('evidence.request.send')).toBe('Send request');
  });
});

describe('direction follows the locale', () => {
  it.each([
    ['en', 'ltr'],
    ['en-AE', 'ltr'],
    ['ar', 'rtl'],
    ['ar-AE', 'rtl'],
  ])('%s is %s', (locale, expected) => {
    expect(dir(locale)).toBe(expected);
  });
});

describe('a missing translation falls back to English', () => {
  it('shows English for the missing key and warns with the key name only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ar = { ...en, home: { ...en.home, signIn: undefined }, app: { title: 'أيفيرا' } };
    // SAFETY: mutation check: withEnglishFallback returned the locale messages unfilled -> this test failed
    const messages = withEnglishFallback('ar', JSON.parse(JSON.stringify(ar)));
    expect(messages.home.signIn).toBe('Sign in');
    expect(messages.app.title).toBe('أيفيرا');
    expect(messages.app.description).toBe(en.app.description);
    expect(warn).toHaveBeenCalledExactlyOnceWith('i18n: ar falls back to English for app.description, home.signIn');
  });

  it('the English catalogue has every key and warns about nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(withEnglishFallback('en', en)).toEqual(en);
    expect(warn).not.toHaveBeenCalled();
  });
});

// AIV-P0-023: the score components take this wording through props.
describe('score and competency wording', () => {
  it.each([
    ['score.backed', { backed: 72 }, '72 of 100 backed by evidence'],
    [
      'score.backedUpTo',
      { backed: 62, upTo: 78 },
      '62 of 100 backed by evidence · up to 78 if claims hold in interview',
    ],
    ['score.backedUpToCompact', { backed: 68, upTo: 84 }, '68 of 100 backed by evidence · up to 84 if claims hold'],
    ['score.upTo', { upTo: 78 }, 'up to 78 if claims hold in interview'],
    ['score.upToCompact', { upTo: 84 }, 'up to 84 if claims hold'],
    ['score.unavailable', {}, 'Score cannot be shown'],
    ['score.level', { proven: 1, levels: 5, needed: 2 }, 'Backed 1 of 5 · job needs 2'],
    ['score.levelBar', { proven: 1, claimed: 4, needed: 2, levels: 5 }, 'Backed 1 of 5, claimed 4, the job needs 2'],
    ['score.aboveNeed', {}, 'Meets target'],
    ['score.meetsNeed', {}, 'Meets target'],
    ['score.short', { short: 2 }, 'Below target'],
    ['score.shortClaimed', { short: 1 }, '1 short, claimed'],
    ['competency.weight', { weight: formatPercent(0.1, 'en') }, 'Weight 10%'],
    ['competency.weightMandatory', { weight: formatPercent(0.2, 'en') }, 'Weight 20% · mandatory'],
    ['competency.sources', { count: 1 }, '1 source'],
    ['competency.sources', { count: 2 }, '2 sources'],
  ] as const)('%s with %o reads "%s"', async (key, values, text) => {
    const t = await getTranslations('en', defaultTimeZone);
    expect(t(key, values)).toBe(text);
  });
});

describe('Scenario: No user-visible text carries the old product name', () => {
  // SAFETY: mutation check: one en.json value set back to "Aivera" -> this test failed
  it('every message says Credalent, never Aivera', () => {
    const text = JSON.stringify(en);
    expect(text).not.toMatch(/aivera/i);
    expect(text).toContain('Credalent');
  });
});

describe('the footer residency line (AIV-P1-454)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['dev', ''],
    ['test', ''],
    ['pilot', 'Data stays in the UAE'],
    ['prod', 'Data stays in the UAE'],
    ['local', 'Data stays in the UAE'],
  ])('on %s reads "%s": dev and test may run the model outside the UAE', async (appEnv, line) => {
    vi.stubEnv('APP_ENV', appEnv);
    const t = await getTranslations('en', defaultTimeZone);
    expect(t('publicShell.footer.residency')).toBe(line);
    expect(t('publicShell.footer.privacy')).toBe('Privacy');
  });
});
