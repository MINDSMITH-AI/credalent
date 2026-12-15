'use client';
// A candidate's request state as an icon and a word (status colour never travels alone, DESIGN.md), and its dated line.

import { useTranslations } from '@credalent/i18n/react';
import { Chip, type ChipTone } from '@credalent/ui';
import { CheckCheck, Circle, Clock, Pencil, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  noRequestKey,
  requestGroup,
  type EvidenceFilter,
  type RequestLine,
  type ScoredRow,
} from '../domain/jobEvidence.ts';

export type Group = Exclude<EvidenceFilter, 'all'>;
export const GROUPS: readonly Group[] = ['notAsked', 'undelivered', 'waiting', 'replied'];
const glyph = (Icon: typeof Circle) => <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
// A bounced request is the one warning; an unsent draft is its own word under "not asked".
export const STATUS: Record<Group | 'draft', { tone: ChipTone; icon: ReactNode }> = {
  notAsked: { tone: 'neutral', icon: glyph(Circle) },
  draft: { tone: 'neutral', icon: glyph(Pencil) },
  undelivered: { tone: 'warn', icon: glyph(TriangleAlert) },
  waiting: { tone: 'info', icon: glyph(Clock) },
  replied: { tone: 'ok', icon: glyph(CheckCheck) },
};

/** The chip for a row's request state; nothing for a member who may not read requests. */
export function RequestChip({ row }: { row: Pick<ScoredRow, 'request'> }) {
  const t = useTranslations('jobEvidence');
  const group = requestGroup(row);
  if (!group) return null;
  const key = group === 'notAsked' && row.request?.status === 'draft' ? 'draft' : group;
  return (
    <Chip tone={STATUS[key].tone} icon={STATUS[key].icon}>
      {t(`status.${key}`)}
    </Chip>
  );
}

/** "Sent 18 Nov · no reply", the date in the viewer's workspace time zone. */
export function RequestText({ request, needsMet }: { request: RequestLine; needsMet: boolean }) {
  const t = useTranslations('jobEvidence.requestStatus');
  if (request.status === 'none') return t(noRequestKey({ needsMet }));
  if (request.status === 'draft') return t(request.status);
  if (request.undelivered) return t('undelivered');
  return request.sentAt ? t(request.status, { sentAt: new Date(request.sentAt) }) : t('sentUndated');
}
