import { getTranslations, type Locale } from '@credalent/i18n';
import type { OperatorBellData } from '../../domain/email.ts';
import { plainLetter } from './plainLetter.ts';

// "Something waits for you" and the 09:00 summary, to an operator (AIV-P2-231). No artboard draws them: they follow the
// other operator team mail. Counts and one link: never a company, a person, a request's number or its words.
export async function renderOperatorBell(
  template: 'operator-waiting' | 'operator-summary',
  { counts, failed, link }: OperatorBellData,
  { locale, origin, synthetic }: { locale: Locale; origin: string; synthetic: boolean },
) {
  const t = await getTranslations(locale, 'UTC');
  const k = 'emails.operatorBell';
  return plainLetter(t, {
    locale,
    origin,
    synthetic,
    subject: t(template === 'operator-waiting' ? `${k}.waitingSubject` : `${k}.summarySubject`),
    said: [],
    items: [
      ...counts.map(({ what, count }) => t(`${k}.count.${what}`, { count })),
      ...failed.map((source) => t('ops.bell.unread', { source: t(`ops.bell.source.${source}`) })),
    ],
    button: t(`${k}.button`),
    link,
    reason: t(`${k}.reason`),
  });
}
