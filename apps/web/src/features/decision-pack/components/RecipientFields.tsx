'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label } from '@credalent/ui';
import { useId } from 'react';
import { RECIPIENTS_MAX, type ShareView } from '../domain/pack.ts';

const error = (id: string, message: string) => (
  <span id={id} role="alert" className="text-meta text-err-text">
    {message}
  </span>
);

/** Who a pack goes to, 1 to 10 people, one fieldset each (AIV-P1-218): "Share pack" and "Email the results" (AIV-P1-306). */
export function RecipientFields({
  view,
  nameHint,
}: {
  view: Pick<ShareView, 'recipients' | 'onRecipientChange' | 'onAdd' | 'onRemove' | 'errors'>;
  nameHint: string;
}) {
  const t = useTranslations('decisionPack.share');
  const formId = useId();
  return (
    <>
      {view.recipients.map((row, i) => {
        const id = `${formId}-${i}`;
        const errors = view.errors[i] ?? {};
        const legend = row.owner
          ? row.name.trim()
            ? t('ownerRow', { name: row.name })
            : t('ownerRowUnnamed')
          : t('person', { n: i + 1 });
        return (
          <fieldset key={row.key} className="flex flex-col gap-3 rounded-card border border-border p-3">
            <legend className="px-1 text-meta font-semibold text-text">{legend}</legend>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-name`}>{t('clientName')}</Label>
              <Input
                id={`${id}-name`}
                required
                maxLength={120}
                autoComplete="off"
                aria-invalid={errors.name || undefined}
                aria-describedby={`${id}-hint${errors.name ? ` ${id}-name-error` : ''}`}
                value={row.name}
                onChange={(event) => view.onRecipientChange(i, 'name', event.target.value)}
              />
              <span id={`${id}-hint`} className="text-meta text-text-2">
                {nameHint}
              </span>
              {errors.name && error(`${id}-name-error`, t('nameRequired'))}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-email`}>{t('clientEmail')}</Label>
              <Input
                id={`${id}-email`}
                type="email"
                required
                maxLength={254}
                autoComplete="off"
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? `${id}-email-error` : undefined}
                value={row.email}
                onChange={(event) => view.onRecipientChange(i, 'email', event.target.value)}
              />
              {errors.email &&
                error(`${id}-email-error`, errors.email === 'duplicate' ? t('emailDuplicate') : t('emailInvalid'))}
            </div>
            {view.recipients.length > 1 && (
              <Button
                className="self-start"
                aria-label={t('removeFor', { who: legend })}
                onClick={() => view.onRemove(i)}
              >
                {t('remove')}
              </Button>
            )}
          </fieldset>
        );
      })}
      {view.onAdd ? (
        <Button className="self-start" onClick={view.onAdd}>
          {t('add')}
        </Button>
      ) : (
        <p className="text-meta text-text-2">{t('max', { max: RECIPIENTS_MAX })}</p>
      )}
    </>
  );
}
