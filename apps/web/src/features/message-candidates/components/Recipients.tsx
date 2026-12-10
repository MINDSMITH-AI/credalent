'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, ClockIcon, StatusBadge } from '@credalent/ui';
import { notDelivered, type Kind, type MessagePage, type Recipient } from '../domain/message.ts';

/**
 * One person's email state: "Decision recorded" before a decision email, then "Sending", "Sent" or "Not delivered" from
 * the send log (AIV-P1-170). A copied email is never shown here: it was not sent.
 */
export function Delivery({ status, decided }: { status: Recipient['delivery']; decided: boolean }) {
  const t = useTranslations('messageCandidates');
  if (status === 'queued' || status === 'sending' || status === 'scheduled')
    return <Chip icon={<ClockIcon className="size-3.5" />}>{t(`delivery.${status}`)}</Chip>;
  if (status === 'sent') return <StatusBadge status="supported" label={t('delivery.sent')} />;
  if (notDelivered(status)) return <StatusBadge status="contradiction" label={t(`delivery.${status ?? 'failed'}`)} />;
  // Taken back before it left (a cancelled scheduled send, AIV-P2-075).
  if (status === 'cancelled') return <StatusBadge status="informational" label={t('delivery.cancelled')} />;
  return decided ? <StatusBadge status="supported" label={t('recorded')} /> : null;
}

/** "To 3 people · Recorded by Ayesha Perera, 18 Nov", each person with their decision or "Selected in the ranking". */
export function Recipients({
  page,
  kind,
  people,
  onCopy,
}: {
  page: MessagePage;
  kind: Kind;
  people: Recipient[];
  /** Where sending is off: "Copy email" per person. */
  onCopy: ((person: Recipient) => void) | null;
}) {
  const t = useTranslations('messageCandidates');
  const decided = kind !== 'own' && page.decisions;
  const line =
    kind === 'own'
      ? t('selectedLine')
      : kind === 'not_advanced'
        ? t('decisionLine.not_advanced')
        : page.round
          ? t('decisionLine.advance', { round: page.round })
          : t('decisionLine.advanceNext');
  return (
    <Card>
      <section aria-labelledby="recipients" className="flex flex-col">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2">
          <h2 id="recipients" className="text-section text-text">
            {t('to', { count: people.length })}
          </h2>
          <span className="text-meta text-text-2">
            {decided
              ? decided.recordedBy
                ? t('recordedBy', { name: decided.recordedBy, date: decided.recordedAt })
                : t('recordedOn', { date: decided.recordedAt })
              : t('selectedBy', { count: people.length })}
          </span>
        </div>
        <ul>
          {people.map((p) => {
            const name = p.name ?? t('unnamed');
            return (
              <li
                key={p.applicationId}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border py-2.5"
              >
                <span className="flex min-w-0 flex-[1_1_200px] flex-col">
                  <span className="font-semibold text-text">{name}</span>
                  <span className="text-meta text-text-2">{p.reachable || onCopy ? line : t('noEmail')}</span>
                </span>
                <Delivery status={p.delivery} decided={kind !== 'own'} />
                {onCopy && (
                  <Button size="compact" aria-label={t('copyFor', { name })} onClick={() => onCopy(p)}>
                    {t('copy')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </Card>
  );
}
