'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, FieldError } from '@credalent/ui';
import { DECLINE_NOTE_MIN, type RoleRequestRecord } from '@credalent/ops';
import type { RoleRequestActionsView } from '../domain/roleRequests.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

/** One open request's "Mark handled" and "Decline" (AIV-P5-016). */
export function RoleRequestActions({ request, view }: { request: RoleRequestRecord; view: RoleRequestActionsView }) {
  const t = useTranslations('ops.requests');
  const who = { role: request.role, email: request.email };
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex items-center gap-2">
        <Button
          size="compact"
          variant="secondary"
          disabled={view.handling}
          aria-label={t('handleName', who)}
          onClick={view.onHandle}
        >
          {t('handle')}
        </Button>
        <ReasonedChange
          size="compact"
          labels={{
            open: t('decline.open'),
            openLabel: t('decline.openName', who),
            title: t('decline.title', who),
            body: t('decline.body'),
            confirm: t('decline.confirm'),
            pending: t('decline.pending'),
            cancel: t('decline.cancel'),
            close: t('decline.close'),
            failed: t('decline.failed'),
            reason: t('decline.reason'),
          }}
          open={view.declineOpen}
          onOpenChange={view.onDeclineOpenChange}
          reason={{
            value: view.note,
            onChange: view.onNoteChange,
            hint: t('decline.hint', { min: DECLINE_NOTE_MIN }),
          }}
          canConfirm={view.canDecline}
          onConfirm={view.onDecline}
          done={null}
        />
      </div>
      {view.failed && (
        <div role="alert">
          <FieldError id={`role-request-${request.id}`}>{t('failed')}</FieldError>
        </div>
      )}
    </div>
  );
}
