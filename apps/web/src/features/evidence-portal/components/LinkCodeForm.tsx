'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label } from '@credalent/ui';
import { useId } from 'react';
import type { LinkCodeModel } from '@/features/candidate-applications/domain/linkCode.ts';
import { InfoIcon } from './PortalPage.tsx';

// AIV-P1-409, under the portal's thanks: the signed-in account's email was not the one the request went to, so the link
// waits for the code emailed there (`sent`), or none could be sent (`refused`). No artboard draws it; it follows the
// portal's own field and status styles. The address is never shown.

export function LinkCodeForm({ model, refused }: { model: LinkCodeModel; refused: boolean }) {
  const t = useTranslations('portal.linkCode');
  const id = useId();
  if (refused) return <p className="max-w-[62ch] text-text-2">{t('refused')}</p>;
  const { result } = model;
  if (result === 'linked') return <output className="block max-w-[62ch] text-text-2">{t('linked')}</output>;
  const problem = result === 'wrong' || result === 'expired' || result === 'invalid' || result === 'failed';
  return (
    <form
      className="flex max-w-[62ch] flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        model.onSubmit();
      }}
    >
      <p className="text-text-2">{t('sent')}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-code`}>{t('label')}</Label>
        <Input
          id={`${id}-code`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className="min-h-11 max-w-48"
          value={model.code}
          aria-invalid={problem || undefined}
          aria-describedby={`${id}-hint ${id}-status`}
          onChange={(event) => model.onCode(event.target.value)}
        />
        <span id={`${id}-hint`} className="text-meta text-text-2">
          {t('hint')}
        </span>
      </div>
      <div>
        {/* Not `disabled` while busy, so focus stays on the button; the hook makes a second press a no-op. */}
        <Button type="submit" variant="primary" size="large" aria-busy={result === 'checking' || undefined}>
          {result === 'checking' ? t('submitting') : t('submit')}
        </Button>
      </div>
      <output id={`${id}-status`} className="block text-meta empty:hidden">
        {problem && (
          <span className="flex items-start gap-1.5 text-err-text">
            <InfoIcon />
            {t(result)}
          </span>
        )}
      </output>
    </form>
  );
}
