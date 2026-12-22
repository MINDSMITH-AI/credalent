// The job's other stated details (AIV-P1-687), on Add a job's job card and in "Edit job details". Deviation: no artboard
// draws these fields; they use the card's own label and field stack. For the recruiter only: never on the public page.
import { SALARY_PERIODS } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { FieldError, Input, Label, Select, Textarea } from '@credalent/ui';
import { useId, useState } from 'react';
import { factErrors, type FactValues } from '../domain/jobFacts.ts';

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
  // Uncontrolled, the inputs hold the values: keep a copy so a message goes once its field is fixed.
  const [typed, setTyped] = useState(values);
  const errors = invalid ? factErrors(onChange ? values : typed) : {};
  const failing = Object.keys(errors) as Field[];
  const bind = (name: Field) => ({
    id: `${id}-${name}`,
    name,
    placeholder: t('notStated'),
    ...(errors[name] && { 'aria-invalid': true, 'aria-describedby': `${id}-${name}-error` }),
    ...(onChange
      ? { value: values[name] ?? '', onChange: (e: { target: { value: string } }) => onChange(name, e.target.value) }
      : { defaultValue: values[name] ?? '' }),
  });
  const row = (name: Field, control: React.ReactNode) => (
    <div className="flex min-w-32 flex-1 flex-col gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{t(name)}</Label>
      {control}
      {errors[name] && <FieldError id={`${id}-${name}-error`}>{t(`errors.${errors[name]}`)}</FieldError>}
    </div>
  );
  const text = (name: Field, maxLength = 200) => row(name, <Input {...bind(name)} maxLength={maxLength} />);
  const numeric = (name: Field) => row(name, <Input {...bind(name)} inputMode="decimal" maxLength={15} />);
  const lines = (name: Field) => row(name, <Textarea {...bind(name)} rows={4} maxLength={4000} />);
  return (
    <fieldset
      className="flex flex-col gap-3"
      onInput={(e) => {
        const { name, value } = e.target as HTMLInputElement;
        setTyped((now) => ({ ...now, [name]: value }));
      }}
    >
      <legend className="mb-1.5 text-body font-bold text-text">{t('legend')}</legend>
      <p className="text-meta text-text-2">{t('private')}</p>
      {failing.length > 0 && (
        <div role="alert">
          <FieldError id={`${id}-summary`}>
            {t('invalid', { fields: failing.map((field) => t(field)).join(', ') })}
          </FieldError>
        </div>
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
            <option value="">{t('notStated')}</option>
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
