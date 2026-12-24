import { defaultTimeZone } from '@credalent/i18n';

// AIV-P1-149: seed.ts plans the demo interviews on Gulf days counted from its run.

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: defaultTimeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** The Gulf calendar day of an instant, as that date's UTC midnight, so two days subtract. */
const gulfDay = (at: Date) => Date.parse(day.format(at));

/** `time` in the Gulf (UTC+4), `days` from `from`'s day there. */
export const gulfTime = (from: Date, days: number, time: string) =>
  new Date(`${new Date(gulfDay(from) + days * 86_400_000).toISOString().slice(0, 10)}T${time}:00+04:00`);
