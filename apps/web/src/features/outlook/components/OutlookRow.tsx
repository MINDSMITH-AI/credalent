'use client';
// AIV-P2-173: "Outlook" in Settings, Integrations: the member's own read-only mail connection. Deviation: no artboard
// draws it (R-Settings.dc.html); it follows the ChatGPT and Claude row above it, and its copy and states are the
// ticket's.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, PreviewConfirmCard } from '@credalent/ui';
import { AlertTriangle, Check, Minus } from 'lucide-react';
import { useId } from 'react';
import type { DisconnectView, OutlookView } from '../domain/outlook.ts';

export function OutlookRow({
  view,
  onConnect,
  disconnect,
}: {
  view: OutlookView;
  onConnect: () => Promise<void>;
  disconnect: DisconnectView;
}) {
  const t = useTranslations('outlook');
  const id = useId();
  const { available, status, outcome } = view;
  const chip = !available
    ? { tone: 'neutral' as const, Icon: Minus, word: t('unavailable') }
    : status === 'connected'
      ? { tone: 'ok' as const, Icon: Check, word: t('connected') }
      : status === 'reconnect'
        ? { tone: 'warn' as const, Icon: AlertTriangle, word: t('reconnect') }
        : { tone: 'neutral' as const, Icon: Minus, word: t('notConnected') };
  // A word from an earlier visit says nothing once the state has moved on.
  const said = outcome && (outcome === 'connected') === (status === 'connected') ? outcome : null;
  return (
    <section
      aria-labelledby={`${id}-name`}
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border py-4"
    >
      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-1">
        <h3 id={`${id}-name`} className="text-body font-bold text-text">
          {t('name')}
        </h3>
        <p className="text-meta text-text-2">{t('description')}</p>
        {!available && <p className="text-meta text-text-2">{t('unavailableHelp')}</p>}
        {said && (
          <p role={said === 'connected' ? 'status' : 'alert'} className="text-meta font-bold text-text">
            {t(`outcome.${said}`)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Chip tone={chip.tone} icon={<chip.Icon aria-hidden="true" />}>
          {chip.word}
        </Chip>
        {available && status !== 'connected' && (
          <form action={onConnect}>
            <Button type="submit" size="compact">
              {status === 'reconnect' ? t('reconnect') : t('connect')}
            </Button>
          </form>
        )}
        {status !== 'none' && (
          <PreviewConfirmCard
            title={t('disconnectTitle')}
            trigger={<Button size="compact">{t('disconnect')}</Button>}
            open={disconnect.open}
            onOpenChange={disconnect.onOpenChange}
            closeLabel={t('close')}
            consequence={t('disconnectConsequence')}
            confirmLabel={t('disconnect')}
            pendingLabel={t('disconnecting')}
            cancelLabel={t('cancel')}
            errorMessage={t('failed')}
            onConfirm={disconnect.onConfirm}
            onCancel={() => {}}
          />
        )}
      </div>
    </section>
  );
}
