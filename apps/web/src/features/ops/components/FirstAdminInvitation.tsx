'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Input, PreviewConfirmCard, SuccessBanner } from '@credalent/ui';
import { useId } from 'react';
import type { FirstAdminView } from '../domain/firstAdmin.ts';
import { FieldRow } from './FieldRow.tsx';
import { CopyLinkRow } from './TeamParts.tsx';

/**
 * The way into a workspace nobody has joined (AIV-P5-084): its first admin's invitation, sent again or to another
 * address. No artboard draws it (deviation, also in the PR body): a card on the workspace's page, each action in the
 * shared preview-confirm dialog.
 */
export function FirstAdminInvitation(view: FirstAdminView) {
  const t = useTranslations('ops.workspaces.firstAdmin');
  const timeZone = useTimeZone();
  const id = useId();
  const { invitation, outcome, previewing } = view;
  const shared = { closeLabel: t('close'), cancelLabel: t('cancel'), errorMessage: t('failed'), onCancel: () => {} };
  const card = (which: 'send' | 'change') => ({
    ...shared,
    open: view.open === which,
    onOpenChange: (open: boolean) => view.onOpenChange(open ? which : null),
    trigger: <Button>{t(`${which}.open`)}</Button>,
    title: t(`${which}.title`),
  });
  const said = (
    <>
      <SuccessBanner>
        {outcome?.ok && (
          <>
            {t(outcome.link ? 'doneLink' : 'done')}
            {outcome.link && <CopyLinkRow label={t('linkLabel')} link={outcome.link} onCopy={view.onCopy} />}
          </>
        )}
      </SuccessBanner>
      {outcome && !outcome.ok && (
        <p role="alert" className="text-body text-err-text">
          {t(`errors.${outcome.error}`)}
        </p>
      )}
    </>
  );
  if (!invitation) return said;
  return (
    <Card title={t('title')} level={2}>
      <div className="flex flex-col gap-3">
        <p className="text-body text-text wrap-anywhere">{invitation.email}</p>
        <p className="text-meta text-text-2">
          {t(invitation.expired ? 'ended' : 'ends', { date: invitation.expiresAt, timeZone: zoneLabel(timeZone) })}
        </p>
        {said}
        <div className="flex flex-wrap gap-2">
          <PreviewConfirmCard
            {...card('send')}
            confirmLabel={t('send.confirm')}
            pendingLabel={t('sending')}
            onConfirm={view.onConfirmSend}
          >
            <p>{t('send.preview', { email: invitation.email })}</p>
          </PreviewConfirmCard>
          <PreviewConfirmCard
            {...card('change')}
            confirmLabel={t(previewing ? 'change.confirm' : 'change.preview')}
            pendingLabel={t('sending')}
            {...(previewing && { editLabel: t('change.back'), onEdit: view.onBack })}
            onConfirm={view.onConfirmChange}
          >
            {previewing ? (
              <p aria-live="polite" className="wrap-anywhere">
                {t('change.summary', { old: invitation.email, email: view.email.trim() })}
              </p>
            ) : (
              <FieldRow id={id} label={t('change.email')} error={view.invalid ? t('change.invalid') : undefined}>
                {(describedBy) => (
                  <Input
                    id={id}
                    type="email"
                    autoComplete="off"
                    maxLength={254}
                    value={view.email}
                    onChange={(e) => view.onEmailChange(e.target.value)}
                    aria-invalid={view.invalid ? true : undefined}
                    aria-describedby={describedBy}
                  />
                )}
              </FieldRow>
            )}
          </PreviewConfirmCard>
        </div>
      </div>
    </Card>
  );
}
