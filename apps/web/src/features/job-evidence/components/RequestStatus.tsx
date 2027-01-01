'use client';
// A candidate's request state as an icon and a word (status colour never travels alone, DESIGN.md), and its dated line.

import { useTranslations } from '@credalent/i18n/react';
import { Chip, type ChipTone } from '@credalent/ui';
import { CheckCheck, Circle, Clock, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { RequestStatusChip } from '@/features/evidence-requests';
import { noRequestKey, type EvidenceFilter, type RequestLine, type ScoredRow } from '../domain/jobEvidence.ts';

export type Group = Exclude<EvidenceFilter, 'all'>;
export const GROUPS: readonly Group[] = ['notAsked', 'undelivered', 'waiting', 'replied'];
const glyph = (Icon: typeof Circle) => <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
// The filter groups' icons; a bounced request is the one warning.
export const STATUS: Record<Group, { tone: ChipTone; icon: ReactNode }> = {
  notAsked: { tone: 'neutral', icon: glyph(Circle) },
  undelivered: { tone: 'warn', icon: glyph(TriangleAlert) },
  waiting: { tone: 'info', icon: glyph(Clock) },
  replied: { tone: 'ok', icon: glyph(CheckCheck) },
};

/**
 * The chip for a row's request: the one request status chip (AIV-P2-163), or "Not asked yet" with none; nothing for a
 * member who may not read requests.
 */
export function RequestChip({ row }: { row: Pick<ScoredRow, 'request' | 'hired'> }) {
  const t = useTranslations('jobEvidence');
  const { request } = row;
  if (!request) return null;
  // Nobody asks a hired person, sent draft or none (AIV-P1-799); what they sent still shows.
  if (row.hired && (request.status === 'none' || request.status === 'draft'))
    return (
      <Chip tone="ok" icon={STATUS.replied.icon}>
        {t('status.hired')}
      </Chip>
    );
  if (request.status !== 'none') return <RequestStatusChip state={request.state} />;
  return (
    <Chip tone={STATUS.notAsked.tone} icon={STATUS.notAsked.icon}>
      {t('status.notAsked')}
    </Chip>
  );
}

/** "Sent 18 Nov · no reply", the date in the viewer's workspace time zone. */
export function RequestText({ request, needsMet }: { request: RequestLine; needsMet: boolean }) {
  const t = useTranslations('jobEvidence.requestStatus');
  if (request.status === 'none') return t(noRequestKey({ needsMet }));
  if (request.status === 'draft') return t(request.status);
  if (request.state === 'notDelivered') return t('undelivered');
  const key = request.state === 'expired' ? 'expired' : request.status;
  return request.sentAt ? t(key, { sentAt: new Date(request.sentAt) }) : t('sentUndated');
}
