'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Field, FieldError, Note, Textarea } from '@credalent/ui';
import { useId, useState } from 'react';
import type { AccessView, SupportAccessPanel as Panel } from '../domain/supportAccess.ts';

// "Support access" (AIV-P5-060, ADR-030): 2.2 Workspace detail (AWorkspace) and 8.5 "Look inside their workspace"
// (A-Ticket). Deviations from the boards: no "by default" (staff never see candidates); no pre-filled reason; the reason
// is a field on 8.5 too, since a request needs one; 8.5's "every page you open is logged" waits for the read-only view.

export function SupportAccessPanel({ panel, view, primary }: { panel: Panel; view: AccessView; primary?: boolean }) {
  const t = useTranslations('ops.supportAccess');
  const zone = zoneLabel(useTimeZone());
  const [reason, setReason] = useState('');
  const errorId = useId();
  const { state, until, admins, mine } = panel;
  const open = state === 'requested' || state === 'approved';
  const names = admins.length ? admins.join(', ') : t('theAdmin');
  const at = until ? { until, zone } : null;
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      <p className="text-body text-text-2">{t('intro')}</p>
      {state !== 'none' && (
        <Note tone={state === 'approved' ? 'ok' : 'warn'} lead={t(`lead.${state}`)} as="output">
          {state === 'requested' && t('requested', { names })}
          {state === 'approved' && at && t('approved', at)}
          {state === 'expired' && at && t('expired', at)}
          {state !== 'requested' && state !== 'approved' && state !== 'expired' && t(`over.${state}`)}
          {state === 'requested' && at && ` ${t('waitsUntil', at)}`}
        </Note>
      )}
      {open && mine && (
        <Button variant="secondary" disabled={view.busy} onClick={view.onTakeBack}>
          {t('takeBack')}
        </Button>
      )}
      {!open && (
        <form
          noValidate
          className="flex w-full flex-col items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            view.onAsk(reason);
          }}
        >
          <Field
            label={t('reason')}
            help={t('reasonHint')}
            error={view.error === 'reason_required' ? t('errors.reason_required') : undefined}
            className="w-full"
          >
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant={primary ? 'primary' : 'secondary'} disabled={view.busy}>
            {t('ask')}
          </Button>
        </form>
      )}
      {view.error && view.error !== 'reason_required' && (
        <FieldError id={errorId}>{t(`errors.${view.error}`)}</FieldError>
      )}
    </Card>
  );
}
