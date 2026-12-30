import { APPLICATIONS_TIME_ZONE } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import { CLOSING_TIME_ZONE, closeDayPassed, withCloseDay } from './closeDay.ts';
import { factsToValues } from './jobFacts.ts';

// AIV-P1-775 (F6, F7, F9). Synthetic job text only.
describe('the day applications close, as the description says it', () => {
  it.each([
    'Applications close on 31 Jan 2027.',
    'Closing date: 31st January, 2027',
    'Please apply by January 31, 2027.',
    'Application deadline is Sunday 31 January 2027',
    'The closing date for applications is 2027-01-31.',
    'Applications close: Sunday, 31 Jan 2027',
    'Closing date - 31 Jan 2027',
  ])('reads "%s"', (line) => {
    expect(withCloseDay({}, `Backend engineer.\n${line}`)).toEqual({ applicationsCloseOn: '2027-01-31' });
  });

  it('is not also the start date, and leaves a real start date alone', () => {
    const description = 'Applications close on 31 Jan 2027.\nStart date: 1 March 2027.';
    expect(withCloseDay({ startDate: '31 January 2027' }, description)).toEqual({
      applicationsCloseOn: '2027-01-31',
    });
    expect(withCloseDay({ startDate: '1 March 2027' }, description)).toEqual({
      applicationsCloseOn: '2027-01-31',
      startDate: '1 March 2027',
    });
  });

  it.each([
    'Start date: 31 Jan 2027.',
    'Applications close soon. We started on 31 Jan 2027.',
    'Applications close on 03/04/2027.',
    'Applications close on 31 Feb 2027.',
    'Applications close on 31 January.',
    'Apply by 1 Feb 2027.\nApplications close on 2 Feb 2027.',
    'Applications close soon, start 1 March 2027.',
    'Applications close once filled, start 1 March 2027',
    'Apply by email, start date 1 March 2027',
    'Do not apply before 1 March 2027',
    'Do not apply by 1 March 2027',
    'The closing date is not 1 May 2027',
    'This is not the closing date: 1 May 2027',
    'Application deadline moved from 1 Jan 2027 to 31 Jan 2027',
    'Applications close on 1 Feb 2027 or 15 Feb 2027',
    'Internal applications close 1 Feb 2027. External applications close 15/02/2027',
    'Applications closed 1 May 2025, reopened. Applications close 3 June',
    'Applications close 1 Feb 2027.\nUpdate: the deadline is now 15 Feb 2027',
    'Applications close 1 Feb 2027.\nExtended to 15 Feb 2027',
    'Applications close 1 Feb 2027.\nUpdate: closing date 15/02/2027',
    'Previous closing date: 1 Jan 2027. We extended it.',
    'Applications closed on 1 Feb 2027 have been reopened until June',
  ])('fills nothing from "%s"', (description) => {
    expect(withCloseDay({ startDate: '31 Jan 2027' }, description)).toEqual({ startDate: '31 Jan 2027' });
  });

  it('takes "old" and "close" as whole words only', () => {
    const description = 'Applications close on 31 Jan 2027 for the gold folder team.\nEnclosed: rota from 1 March 2027';
    expect(withCloseDay({}, description)).toEqual({ applicationsCloseOn: '2027-01-31' });
  });

  // SAFETY: mutation check: `<` made `<=` in closeDayPassed -> this test failed
  it('has passed only once its day is over in the applications time zone', () => {
    expect(CLOSING_TIME_ZONE).toBe(APPLICATIONS_TIME_ZONE);
    // 20:30 UTC is already 1 February in Asia/Dubai.
    const now = new Date('2027-01-31T20:30:00Z');
    expect(closeDayPassed('2027-01-31', now)).toBe(true);
    expect(closeDayPassed('2027-02-01', now)).toBe(false);
    expect(closeDayPassed('', now)).toBe(false);
  });

  it('shows a fact labelled with a key in words', () => {
    expect(
      factsToValues({
        other: [
          { label: 'on_call', value: 'One week in six' },
          { label: 'Travel', value: 'Rare' },
        ],
      }).otherFacts,
    ).toBe('On call: One week in six\nTravel: Rare');
  });
});
