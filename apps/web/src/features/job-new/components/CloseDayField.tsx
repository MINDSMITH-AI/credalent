// Deviation (AIV-P1-775): the Pilot-JobNew artboard draws no "Applications close"; it uses the card's own label and field.
import { useTranslations } from '@credalent/i18n/react';
import { Input, Label } from '@credalent/ui';
import { useId, useState, type ReactNode } from 'react';
import { PastCloseNote } from './PastCloseNote.tsx';

/** "Applications close" on Add a job's job card, posted with the job as `applicationsCloseOn`. */
export function CloseDayField({ defaultValue, optional }: { defaultValue: string; optional: ReactNode }) {
  const t = useTranslations('applicationDates');
  const id = useId();
  // A copy of the uncontrolled input, for the warning.
  const [day, setDay] = useState(defaultValue);
  return (
    <>
      <Label htmlFor={id}>
        {t('closeLabel')}
        {optional}
      </Label>
      <Input
        id={id}
        name="applicationsCloseOn"
        type="date"
        defaultValue={defaultValue}
        onInput={(event) => setDay(event.currentTarget.value)}
        aria-describedby={`${id}-help ${id}-past`}
      />
      <p id={`${id}-help`} className="text-meta text-text-2">
        {t('closeHelp')}
      </p>
      <PastCloseNote id={`${id}-past`} day={day} />
    </>
  );
}
