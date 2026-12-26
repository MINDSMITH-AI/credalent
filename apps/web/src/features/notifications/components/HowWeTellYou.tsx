// "How we tell you" and "Quiet time" (R-Notify, AIV-P2-182). Deviations from the artboard:
// - No "Phone" column until AIV-P2-195.
// - "A candidate sends evidence", not "proof": the product copy rule (AIV-P1-352).
// - A locked cell of "Sign-in and security" also reads "Always on" to a screen reader.
// - A change is saved as it is made; one that was not saved stays on screen with "Save again" (the artboard draws no
//   failure).
// - The checkboxes sit in 44 px rows, not 19 px boxes alone (DESIGN.md target size).
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Checkbox } from '@credalent/ui';
import { Lock } from 'lucide-react';
import { choiceSubjects, withChannel, type Channel, type HowWeTellYouProps } from '../domain/choices.ts';

const channels: [Channel, 'inApp' | 'byEmail'][] = [
  ['appOff', 'inApp'],
  ['emailOff', 'byEmail'],
];
const cell = 'border-t border-border px-2 text-center';
const head = 'px-2 pb-2 text-meta font-bold text-text-3';

export function HowWeTellYou({ choices, failed, onChange, onRetry }: HowWeTellYouProps) {
  const t = useTranslations('bell.choices');
  const toggles = [
    ['quiet', 'quiet', 'quietLine'],
    ['digest', 'digest', 'digestLine'],
  ] as const;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card as="section" flush aria-labelledby="choices-title">
        <h2 id="choices-title" className="px-5 pt-5 pb-3.5 text-card font-bold text-text">
          {t('title')}
        </h2>
        {failed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 px-5 pb-3 text-body text-err-text">
            {t('failed')}
            <Button size="compact" onClick={onRetry}>
              {t('retry')}
            </Button>
          </div>
        )}
        <table aria-labelledby="choices-title" className="w-full border-collapse text-start text-body">
          <thead>
            <tr>
              <th scope="col" className={`${head} ps-5 text-start`}>
                {t('about')}
              </th>
              <th scope="col" className={head}>
                {t('app')}
              </th>
              <th scope="col" className={`${head} pe-5`}>
                {t('email')}
              </th>
            </tr>
          </thead>
          <tbody>
            {choiceSubjects.map((subject) => (
              <tr key={subject}>
                <th scope="row" className="border-t border-border px-5 py-2 text-start font-normal">
                  <b className="text-text">{t(`subject.${subject}.name`)}</b>
                  <span className="block text-meta text-text-3">{t(`subject.${subject}.line`)}</span>
                </th>
                {channels.map(([channel, named]) => (
                  <td key={channel} className={cell}>
                    <Checkbox
                      className="min-w-11 justify-center"
                      label={<span className="sr-only">{t(named, { subject: t(`subject.${subject}.name`) })}</span>}
                      checked={!choices[channel].includes(subject)}
                      onChange={(event) => onChange(withChannel(choices, channel, subject, event.target.checked))}
                    />
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="border-t border-border px-5 py-2 text-start font-normal">
                <b className="text-text">{t('security.name')}</b>
                <span className="block text-meta text-text-3">{t('security.line')}</span>
              </th>
              {channels.map(([channel]) => (
                <td key={channel} className={`${cell} text-text-3`}>
                  <Lock aria-hidden="true" className="mx-auto size-4" />
                  <span className="sr-only">{t('security.on')}</span>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </Card>
      <Card as="section" aria-labelledby="quiet-title" contentClassName="flex flex-col">
        <h2 id="quiet-title" className="mb-2 text-card font-bold text-text">
          {t('quietTitle')}
        </h2>
        {toggles.map(([key, name, line]) => (
          <Checkbox
            key={key}
            className="flex-row-reverse justify-between border-t border-border py-2 first-of-type:border-t-0"
            label={
              <span>
                <b>{t(name)}</b>
                <span className="block text-meta text-text-3">{t(line)}</span>
              </span>
            }
            checked={choices[key]}
            onChange={(event) => onChange({ ...choices, [key]: event.target.checked })}
          />
        ))}
      </Card>
    </div>
  );
}
