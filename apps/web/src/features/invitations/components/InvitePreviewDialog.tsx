'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, Field, Input, PreviewConfirmCard, SuccessBanner, Textarea } from '@credalent/ui';
import { INVITE_MESSAGE_MAX } from '@credalent/intake';
import type { InviteView } from '../domain/invitation.ts';

// AIV-P2-023: "Invite to this role": the shared preview-confirm card with the editable message. With email off, or no
// address, the link and message are shown once to copy. Presentational.

export function InvitePreviewDialog({ view, jobTitle }: { view: InviteView; jobTitle: string }) {
  const t = useTranslations('invitations.invite');
  const { preview, error, sent } = view;
  const link = preview?.channel === 'link';
  return (
    <>
      <SuccessBanner>{sent?.channel === 'email' && t('sent')}</SuccessBanner>
      {sent?.channel === 'link' && (
        <Dialog title={t('copyTitle')} closeLabel={t('close')} open onOpenChange={(open) => !open && view.onDone()}>
          <div className="flex flex-col gap-3 pb-4">
            <p>{t('once')}</p>
            <Field label={t('link')}>{(c) => <Input {...c} readOnly value={sent.link} />}</Field>
            <Field label={t('message')}>{(c) => <Textarea {...c} readOnly rows={5} value={sent.message} />}</Field>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void view.onCopy(`${sent.message}\n\n${sent.link}`)}>
                {t('copy')}
              </Button>
              <output>{view.copied ? t('copied') : ''}</output>
            </div>
          </div>
        </Dialog>
      )}
      {view.open && (
        <PreviewConfirmCard
          open
          onOpenChange={() => {}}
          closeLabel={t('close')}
          title={
            preview ? t('title', { name: preview.name, job: preview.jobTitle }) : t('loadingTitle', { job: jobTitle })
          }
          confirmLabel={error ? t('retry') : link ? t('createLink') : t('send')}
          pendingLabel={link ? t('creating') : t('sending')}
          cancelLabel={t('cancel')}
          errorMessage={error ? t(`errors.${error}`) : ''}
          confirmDisabled={preview ? !view.message.trim() : !error}
          onConfirm={
            preview
              ? view.onSend
              : () => {
                  void view.onRetry();
                  return false;
                }
          }
          onCancel={view.onCancel}
        >
          {!preview && !error && <output>{t('loading')}</output>}
          {!preview && error && <p role="alert">{t(`errors.${error === 'failed' ? 'previewFailed' : error}`)}</p>}
          {preview && (
            <div className="flex flex-col gap-3">
              <p className="font-bold">{t(link ? 'notCreated' : 'notSent')}</p>
              {preview.replaces && <p>{t('replaces')}</p>}
              <Field label={t('message')}>
                {(c) => (
                  <Textarea
                    {...c}
                    rows={6}
                    maxLength={INVITE_MESSAGE_MAX}
                    value={view.message}
                    onChange={(event) => view.onMessageChange(event.target.value)}
                  />
                )}
              </Field>
            </div>
          )}
        </PreviewConfirmCard>
      )}
    </>
  );
}
