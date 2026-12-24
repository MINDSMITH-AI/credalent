'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Input, Label, PreviewConfirmCard, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId } from 'react';
import { packHref } from '@/features/ranking/domain/pack.ts';
import type { SendPage, SendView, SentShortlist as Sent } from '../domain/send.ts';
import { ReasonField } from './ReasonField.tsx';

// AIV-P1-268: board S.6's sent card: "Sent. We will tell you the moment Huda answers.", its four steps, and "Undo send"
// for 30 seconds, then "Revoke link" per link. Deviations: each step's bar is ink once reached and its word says the
// state too, so the bar is never the only signal; "Open decision pack" (record decisions and the hire) and "Send another
// shortlist" are added below it; each link is shown once to copy, and "Issue a new link" replaces one (AIV-P1-477).
// The S.6 artboard draws neither; they are what lets a client act when an email bounces. "Issue a new link" asks for the
// person's reason, its audit note (AIV-P1-517).

export function SentShortlist({ page, sent, view }: { page: SendPage; sent: Sent; view: SendView }) {
  const t = useTranslations('decisionPack.send');
  const tShare = useTranslations('decisionPack.share');
  const tLock = useTranslations('featureLock');
  const linkId = useId();
  const zone = zoneLabel(useTimeZone());
  const steps = [
    [
      t('sentStep'),
      sent.today ? t('sentToday', { date: sent.sharedAt, zone }) : t('sentAt', { date: sent.sharedAt, zone }),
      true,
    ],
    [t('opened'), sent.openedAt ? t('sentAt', { date: sent.openedAt, zone }) : t('notYet'), sent.openedAt !== null],
    [t('decided'), t('decidedOf', { decided: sent.decided, of: sent.of }), sent.decided > 0],
    [t('booked'), String(sent.interviews), sent.interviews > 0],
  ] as const;
  return (
    <Card as="section" tone="ink" aria-labelledby="shortlist-sent" contentClassName="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="shortlist-sent" className="font-display text-card text-text">
          {t('sent', { name: sent.client })}
        </h3>
        {view.undoOpen && (
          <Button size="compact" disabled={view.undoing} onClick={view.onUndo}>
            {view.undoing ? t('undoing') : t('undo')}
          </Button>
        )}
      </div>
      <ol aria-label={t('progress')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map(([label, value, reached]) => (
          <li key={label} className="flex flex-col gap-2">
            <span
              aria-hidden="true"
              className={`h-1.5 rounded-full ${reached ? 'bg-data-blue' : 'bg-surface-subtle'}`}
            />
            <span className="font-bold text-text">{label}</span>
            <span className="text-meta text-text-2">{value}</span>
          </li>
        ))}
      </ol>
      {view.undo === 'expired' && (
        <p role="alert" className="text-meta text-text">
          {t('undoExpired')}
        </p>
      )}
      {view.undo === 'failed' && (
        <p role="alert" className="text-meta text-err-text">
          {t('undoFailed')}
        </p>
      )}
      {!view.undoOpen && sent.links.length > 0 && (
        <ul className="flex flex-col gap-2">
          {sent.links.map((l) => (
            // The recipient's name is visible, so each pair of buttons says whose link it acts on (AIV-P1-694).
            <li key={l.shareId} className="flex flex-wrap items-center gap-2">
              <span className="text-body font-bold text-text">{l.client}</span>
              <PreviewConfirmCard
                title={t('reissueTitle', { client: l.client })}
                trigger={
                  <Button size="compact" aria-label={t('reissueFor', { client: l.client })}>
                    {t('reissue')}
                  </Button>
                }
                open={view.reissuing === l.shareId}
                onOpenChange={(open) => view.onReissuing(open ? l.shareId : null)}
                closeLabel={tShare('close')}
                consequence={t('reissueConsequence')}
                confirmLabel={t('reissue')}
                pendingLabel={t('reissuing')}
                cancelLabel={tShare('cancel')}
                errorMessage={view.reissueLocked ? tLock('reason') : t('reissueFailed')}
                confirmDisabled={!view.reissueReason.trim()}
                onConfirm={() => view.onReissue(l.shareId, l.client)}
                onCancel={() => {}}
              >
                <ReasonField value={view.reissueReason} onChange={view.onReissueReason} />
              </PreviewConfirmCard>
              <Button
                size="compact"
                variant="destructive"
                disabled={view.revoking === l.shareId}
                aria-label={tShare('revokeFor', { client: l.client })}
                onClick={() => view.onRevoke(l.shareId)}
              >
                {tShare('revoke')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {view.revokeFailed && (
        <p role="alert" className="text-meta text-err-text">
          {tShare('revokeFailed')}
        </p>
      )}
      {view.linked && (
        <div className="flex flex-col gap-3">
          <output className="block text-body text-text">
            {view.emailed ? t('linkedEmailed') : tShare('linked', { count: view.linked.length })}
          </output>
          {view.linked.map((link, i) => (
            <div key={link.url} className="flex flex-col gap-2">
              <Label htmlFor={`${linkId}-${i}`}>{tShare('copyFor', { client: link.client })}</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id={`${linkId}-${i}`}
                  readOnly
                  value={link.url}
                  className="min-w-0 flex-1"
                  onFocus={(event) => event.target.select()}
                />
                <Button
                  size="compact"
                  aria-label={t('copyFor', { client: link.client })}
                  onClick={() => view.onCopy(link.url)}
                >
                  {view.copied === link.url ? t('copied') : t('copy')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2.5">
        {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link href={packHref(page.jobId, sent.packId) as Route} className={buttonClassName('secondary', 'compact')}>
          {t('openPack')}
        </Link>
        <Button size="compact" variant="ghost" onClick={view.onAnother}>
          {t('another')}
        </Button>
      </div>
    </Card>
  );
}
