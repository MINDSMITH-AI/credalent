'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Field, Note, Textarea } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';
import type { AccessView, SupportAccessPanel as Panel } from '../domain/supportAccess.ts';

// "Support access" (AIV-P5-060, ADR-030): 2.2 Workspace detail (A-Workspace) and 8.5 "Look inside their workspace"
// (A-Ticket). Deviations from the boards: one panel for both, titled "Support access", where 2.2 draws an "Ask for
// access" button in the header and 8.5 the title "Look inside their workspace"; no "by default" (staff never see
// candidates); no pre-filled reason, and the reason is a field on 8.5 too, since a request needs one; the button reads
// "Ask for 24 hours of access", not "Ask for 24 hours"; after asking it says who was asked and when the request lapses,
// not "Asked just now ... in their bell and in this request"; "Take it back", "Ran out", refused and lapsed states and
// the suspended workspace's missing form are drawn by no board.

export function SupportAccessPanel({ panel, view, primary }: { panel: Panel; view: AccessView; primary?: boolean }) {
  const t = useTranslations('ops.supportAccess');
  const zone = zoneLabel(useTimeZone());
  const [reason, setReason] = useState('');
  const { state, until, admins, mine, canAsk, noAdmin } = panel;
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
      {state === 'approved' && mine && (
        <Link
          href={`/ops/workspaces/${panel.workspaceId}/setup` as Route}
          prefetch={false}
          className="font-bold underline underline-offset-2"
        >
          {t('openSetup')}
        </Link>
      )}
      {open && mine && (
        <Button variant="secondary" disabled={view.busy} onClick={view.onTakeBack}>
          {t('takeBack')}
        </Button>
      )}
      {!open && noAdmin && <p className="text-body text-text">{t('errors.no_admin')}</p>}
      {!open && canAsk && (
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
        <p role="alert" className="text-meta font-bold text-err-text">
          {t(`errors.${view.error}`)}
        </p>
      )}
    </Card>
  );
}
