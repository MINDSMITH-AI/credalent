'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Label, PreviewConfirmCard, SuccessBanner, Textarea } from '@credalent/ui';
import { useId, useState } from 'react';
import { ARCHIVE_REASON_MAX, type ArchiveView, type Blocked } from '../domain/archive.ts';

// AIV-P2-140: Archive and Restore, from All people and the candidate profile. No artboard draws them (a listed
// deviation): the shared PreviewConfirmCard, as the other bulk actions use it, lists who is affected and who is not
// and why, takes a required reason.

/** The outcome of the last confirm, a failed check, and the open preview. */
export function ArchiveDialog({ view }: { view: ArchiveView }) {
  const t = useTranslations('people.archive');
  const reasonId = useId();
  const errorId = useId();
  // The element that opened the card, given focus back when it closes, while it is still on the page (WCAG 2.4.3).
  const [opener, setOpener] = useState<{ opened: number; element: Element | null }>({ opened: 0, element: null });
  if (view.preview && opener.opened !== view.opened)
    setOpener({ opened: view.opened, element: typeof document === 'undefined' ? null : document.activeElement });
  const { preview, done } = view;
  const unnamed = t('unnamed');
  const blockedText = (b: Blocked) =>
    b.block.kind === 'process'
      ? t('blocked.process', { name: b.name ?? unnamed, job: b.block.jobTitle })
      : t('blocked.request', { name: b.name ?? unnamed });
  return (
    <>
      <SuccessBanner>
        {done && (
          <>
            {t(`done.${done.mode}`, { count: done.done })}
            {done.blocked.map((b) => ` ${blockedText(b)}`).join('')}
          </>
        )}
      </SuccessBanner>
      {view.askAdmin && (
        <p role="alert" className="text-body text-err-text">
          {t('askAdmin')}
        </p>
      )}
      {view.checkFailed && (
        <p role="alert" className="text-body text-err-text">
          {t('checkFailed')}
        </p>
      )}
      {preview && (
        <PreviewConfirmCard
          key={view.opened}
          open
          onOpenChange={(open) => !open && view.onCancel()}
          onCloseAutoFocus={(event) => {
            if (opener.element instanceof HTMLElement && opener.element.isConnected) {
              event.preventDefault();
              opener.element.focus();
            }
          }}
          closeLabel={t('close')}
          title={t(`title.${preview.mode}`, { count: preview.people.length })}
          consequence={t(`consequence.${preview.mode}`)}
          confirmLabel={t(`confirm.${preview.mode}`)}
          pendingLabel={t(`pending.${preview.mode}`)}
          confirmDisabled={preview.people.length === 0}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          onConfirm={view.onConfirm}
          onCancel={view.onCancel}
        >
          {preview.people.length > 0 && (
            <>
              <p>{t(`will.${preview.mode}`, { count: preview.people.length })}</p>
              <ul className="mt-1 flex flex-col divide-y divide-border">
                {preview.people.map((person) => (
                  <li key={person.id} className="py-2 font-bold">
                    {person.name ?? unnamed}
                  </li>
                ))}
              </ul>
            </>
          )}
          {preview.blocked.length > 0 && (
            <>
              <p className="mt-3">{t('notArchived')}</p>
              <ul className="mt-1 flex flex-col gap-1">
                {preview.blocked.map((b) => (
                  <li key={b.id}>{blockedText(b)}</li>
                ))}
              </ul>
            </>
          )}
          {preview.people.length > 0 && (
            <div className="mt-3 flex flex-col gap-1.5">
              <Label htmlFor={reasonId}>{t('reason')}</Label>
              <Textarea
                id={reasonId}
                required
                rows={2}
                maxLength={ARCHIVE_REASON_MAX}
                aria-invalid={view.reasonMissing || undefined}
                aria-describedby={view.reasonMissing ? errorId : undefined}
                value={view.reason}
                onChange={(event) => view.onReasonChange(event.target.value)}
              />
              {view.reasonMissing && (
                <span id={errorId} className="text-meta text-err-text">
                  {t('reasonRequired')}
                </span>
              )}
            </div>
          )}
        </PreviewConfirmCard>
      )}
    </>
  );
}
