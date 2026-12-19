// The job's other stated details (AIV-P1-687), on Add a job's job card and in "Edit job details". Deviation: no artboard
// draws these fields; they use the card's own label and field stack. For the recruiter only: never on the public page.
import { SALARY_PERIODS } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { Input, Label, Select, Textarea } from '@credalent/ui';
import { useId } from 'react';
import type { FactValues } from '../domain/jobFacts.ts';

type Field = keyof FactValues;

export function JobFactsFields({
  values,
  onChange,
  invalid,
  salaryNotRead,
}: {
  values: Partial<FactValues>;
  /** Controlled when given (the edit dialog); otherwise the form posts the fields. */
  onChange?: (field: Field, value: string) => void;
  invalid?: boolean | undefined;
  salaryNotRead?: boolean;
}) {
  const t = useTranslations('jobFacts');
  const id = useId();
  const bind = (name: Field) => ({
    id: `${id}-${name}`,
    name,
    placeholder: t('periods.none'),
    ...(onChange
      ? { value: values[name] ?? '', onChange: (e: { target: { value: string } }) => onChange(name, e.target.value) }
      : { defaultValue: values[name] ?? '' }),
  });
  const row = (name: Field, control: React.ReactNode) => (
    <div className="flex min-w-32 flex-1 flex-col gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{t(name)}</Label>
      {control}
    </div>
  );
  const text = (name: Field, maxLength = 200) => row(name, <Input {...bind(name)} maxLength={maxLength} />);
  const numeric = (name: Field) => row(name, <Input {...bind(name)} inputMode="decimal" maxLength={15} />);
  const lines = (name: Field) => row(name, <Textarea {...bind(name)} rows={4} maxLength={4000} />);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 text-body font-bold text-text">{t('legend')}</legend>
      <p className="text-meta text-text-2">{t('private')}</p>
      {invalid && (
        <p role="alert" className="text-meta font-bold text-err-text">
          {t('invalid')}
        </p>
      )}
      {text('employmentType')}
      {salaryNotRead && !values.salaryMin && <p className="text-meta text-text">{t('salaryNotRead')}</p>}
      <div className="flex flex-wrap gap-3">
        {numeric('salaryMin')}
        {numeric('salaryMax')}
        {text('salaryCurrency', 3)}
        {row(
          'salaryPeriod',
          <Select {...bind('salaryPeriod')}>
            <option value="">{t('periods.none')}</option>
            {SALARY_PERIODS.map((period) => (
              <option key={period} value={period}>
                {t(`periods.${period}`)}
              </option>
            ))}
          </Select>,
        )}
      </div>
      {text('bonus', 300)}
      <div className="flex flex-wrap gap-3">
        {numeric('openings')}
        {numeric('officeDays')}
      </div>
      {text('startDate')}
      {text('languages', 1000)}
      {text('visa', 500)}
      {lines('interviewRounds')}
      {lines('otherFacts')}
    </fieldset>
  );
}
