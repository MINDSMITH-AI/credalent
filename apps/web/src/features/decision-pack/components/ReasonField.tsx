'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Label, Textarea } from '@credalent/ui';
import { useId } from 'react';
import { REASON_MAX } from '../domain/pack.ts';

/** "Reason, recorded in the audit log" in a share's or a new link's confirm (AIV-P1-517): the entry's note. */
export function ReasonField({ value, onChange }: { value: string; onChange: (reason: string) => void }) {
  const t = useTranslations('decisionPack');
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('reason')}</Label>
      <Textarea
        id={id}
        required
        rows={2}
        maxLength={REASON_MAX}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
