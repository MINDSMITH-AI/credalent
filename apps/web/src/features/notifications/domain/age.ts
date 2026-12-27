import { defaultLocale, formatDate, type getTranslations } from '@credalent/i18n';

const DAY = 86_400_000;

/** How long ago something came, as the bells say it: minutes, hours, "Yesterday", a weekday, then a date. */
export function ageIn(t: Awaited<ReturnType<typeof getTranslations>>, timeZone: string, now: Date) {
  const day = (of: Date) => formatDate(of, defaultLocale, timeZone);
  return (at: Date) => {
    const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
    if (minutes < 1) return t('bell.age.now');
    if (minutes < 60) return t('bell.age.minutes', { count: minutes });
    if (day(at) === day(now)) return t('bell.age.hours', { count: Math.floor(minutes / 60) });
    if (day(at) === day(new Date(now.getTime() - DAY))) return t('bell.age.yesterday');
    return now.getTime() - at.getTime() < 7 * DAY ? t('bell.age.weekday', { at }) : t('bell.age.date', { at });
  };
}
