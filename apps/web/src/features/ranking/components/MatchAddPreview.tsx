'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Checkbox, PreviewConfirmCard, SuccessBanner } from '@credalent/ui';
import type { MatchesView } from '../domain/matches.ts';

// AIV-P2-156's "Add to job" preview on the match list: who is added, the right-to-process tick, then Confirm.

export function MatchAddPreview({ view, jobTitle }: { view: MatchesView; jobTitle: string }) {
  const t = useTranslations('matches.add');
  const tImport = useTranslations('import.rightToProcess');
  const { preview, done } = view;
  const people = preview?.people;
  return (
    <>
      <SuccessBanner>
        {done &&
          [t('done', { count: done.added }), done.notAdded > 0 && t('notAdded', { count: done.notAdded })]
            .filter(Boolean)
            .join(' ')}
      </SuccessBanner>
      {preview && (
        <PreviewConfirmCard
          open
          onOpenChange={() => {}}
          closeLabel={t('close')}
          title={t('title')}
          {...(people?.length === 0 && { consequence: t('nobody') })}
          confirmLabel={preview.failed ? t('retry') : t('confirm')}
          pendingLabel={t('pending')}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          confirmDisabled={!(preview.failed && !people) && !(preview.confirmed && people?.length)}
          onConfirm={
            people
              ? view.onConfirmAdd
              : () => {
                  void view.onAdd(preview.personIds);
                  return false;
                }
          }
          onCancel={view.onCancelAdd}
        >
          {!people && !preview.failed && <output>{t('loading')}</output>}
          {!people && preview.failed && <p role="alert">{t('previewFailed')}</p>}
          {people && (
            <div className="flex flex-col gap-3">
              {people.length > 0 && <p>{t('summary', { count: people.length, job: jobTitle })}</p>}
              {preview.notAddable > 0 && <p>{t('notAddable', { count: preview.notAddable })}</p>}
              <ul className="flex flex-col divide-y divide-border">
                {people.map((person) => (
                  <li key={person.personId} className="py-2 font-bold">
                    {person.name}
                  </li>
                ))}
              </ul>
              {people.length > 0 && (
                <Checkbox
                  checked={preview.confirmed}
                  onChange={(event) => view.onConfirmedChange(event.target.checked)}
                  label={tImport('v1', { title: jobTitle })}
                />
              )}
            </div>
          )}
        </PreviewConfirmCard>
      )}
    </>
  );
}
