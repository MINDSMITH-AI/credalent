import { useTranslations } from '@credalent/i18n/react';
import { Input, Label } from '@credalent/ui';
import { useId } from 'react';
import { PastCloseNote } from '@/features/job-new';

type Field = 'applicationsOpenOn' | 'applicationsCloseOn';

/**
 * "Applications open" and "Applications close" (AIV-P3-017): two optional days, in "Edit job details" and the publish
 * preview; without `openOn`, "Applications close" alone, in "Reopen job" (AIV-P1-725). '' is no limit. Deviation: no
 * artboard draws them; they follow the dialog's own "Next deadline" date fields.
 */
export function ApplicationDaysFields({
  openOn,
  closeOn,
  onChange,
  invalid = false,
  errorId,
}: {
  openOn?: string;
  closeOn: string;
  onChange: (field: Field, value: string) => void;
  /** The close day was refused (before the open day, or past when publishing); the message is shown by the form. */
  invalid?: boolean;
  /** The id of the form's message saying why, which the close field is then described by. */
  errorId?: string;
}) {
  const t = useTranslations('applicationDates');
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-body font-bold">{t('legend')}</legend>
      <p id={`${id}-help`} className="text-meta text-text-2">
        {t('help')}
      </p>
      <div className="flex flex-wrap gap-3">
        {openOn !== undefined && (
          <div className="flex min-w-40 flex-1 flex-col gap-2">
            <Label htmlFor={`${id}-open`}>{t('openLabel')}</Label>
            <Input
              id={`${id}-open`}
              type="date"
              aria-describedby={`${id}-help`}
              value={openOn}
              onChange={(event) => onChange('applicationsOpenOn', event.target.value)}
            />
          </div>
        )}
        <div className="flex min-w-40 flex-1 flex-col gap-2">
          <Label htmlFor={`${id}-close`}>{t('closeLabel')}</Label>
          <Input
            id={`${id}-close`}
            type="date"
            aria-describedby={invalid && errorId ? `${id}-help ${errorId}` : `${id}-help ${id}-past`}
            aria-invalid={invalid || undefined}
            value={closeOn}
            onChange={(event) => onChange('applicationsCloseOn', event.target.value)}
          />
        </div>
      </div>
      {/* Not beside a refusal that already says so. */}
      <PastCloseNote id={`${id}-past`} day={invalid ? '' : closeOn} />
    </fieldset>
  );
}
