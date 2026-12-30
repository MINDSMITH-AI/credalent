'use client';

import { LINK_ORIGINS, type LinkOrigin } from '@credalent/intake';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Input, Label, RadioGroup } from '@credalent/ui';
import { useId } from 'react';
import type { AddWorkLinkView } from '../domain/addLink.ts';

// AIV-P1-469 deviation: no artboard draws "Add a work link". The candidate profile (board 5.2c) has no "More actions"
// menu (the QA run's menu is the ranking row's), so it is a compact secondary button beside "Correct name" and
// "Archive", which also act on the candidate's record, opening the shared Dialog with the shared fields; Add is the
// dialog's one primary button. The server decides who sees it (admins and recruiters) and checks it again.

/** `triggerless`: opened by the caller's own action (the candidate header's "More actions" menu, AIV-P1-694). */
export function AddWorkLink({
  view,
  name,
  triggerless = false,
}: {
  view: AddWorkLinkView;
  name: string;
  triggerless?: boolean;
}) {
  const t = useTranslations('evidence.addLink');
  const id = useId();
  return (
    <Dialog
      open={view.open}
      onOpenChange={view.onOpenChange}
      title={t('title')}
      closeLabel={t('close')}
      closeDisabled={view.pending}
      {...(!triggerless && { trigger: <Button size="compact">{t('open')}</Button> })}
    >
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          view.onConfirm();
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-url`}>{t('url')}</Label>
          <Input
            id={`${id}-url`}
            type="url"
            inputMode="url"
            required
            maxLength={2048}
            placeholder={t('placeholder')}
            // The browser keeps no candidate link in its form history (AGENTS.md 1.2).
            autoComplete="off"
            aria-invalid={view.error === 'invalidUrl'}
            aria-describedby={view.error ? `${id}-error` : undefined}
            value={view.url}
            onChange={(event) => view.onUrlChange(event.target.value)}
          />
        </div>
        <RadioGroup
          legend={t('origin')}
          value={view.origin}
          onValueChange={(value) => view.onOriginChange(value as LinkOrigin)}
          options={LINK_ORIGINS.map((origin) => ({ value: origin, label: t(`origins.${origin}`) }))}
        />
        <p className="text-meta text-text-2">{t('note')}</p>
        <DialogFooter
          cancel={
            <Button type="button" onClick={() => view.onOpenChange(false)} disabled={view.pending}>
              {t('cancel')}
            </Button>
          }
          main={
            <Button type="submit" variant="primary" disabled={view.pending}>
              {view.pending ? t('adding') : t('confirm')}
            </Button>
          }
        >
          {view.error && (
            <p id={`${id}-error`} role="alert" className="w-full text-meta font-bold text-err-text">
              {t(`errors.${view.error}`, { name })}
            </p>
          )}
        </DialogFooter>
      </form>
    </Dialog>
  );
}
