'use client';
// AIV-P1-518: "Strongest evidence" on a ranked row (R-Ranking 5.1): the words the row's reason cites under the
// highlight, with their mono source line, linked to the item on the profile, under the reason line (ReasonLine.tsx).
// A row whose reason is a claim has no quote: a claim is never highlighted.

import { useTranslations } from '@credalent/i18n/react';
import { EvidenceHighlight } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import type { RowQuote } from '../domain/ranking.ts';

export function QuoteLine({
  quote,
  itemId,
  personId,
  jobId,
}: {
  quote: RowQuote;
  itemId: string;
  personId: string;
  jobId: string;
}) {
  const t = useTranslations();
  return (
    <span className="mt-1 flex max-w-[64ch] flex-col items-start gap-1 text-meta text-text-2">
      <span className="font-bold text-text">{t('ranking.quote.title')}</span>
      {/* Built from opaque ids only: the excerpt never reaches a URL. */}
      <Link href={`${profileHref(personId, jobId)}#${evidenceAnchor(itemId)}` as Route} className="text-text">
        <EvidenceHighlight
          text={quote.text}
          citations={[{ start: 0, end: quote.text.length, sourceId: itemId }]}
          markLabel={t('candidateProfile.markLabel')}
          source={
            quote.checkedAt ? t('ranking.quote.source', { source: quote.source, date: quote.checkedAt }) : quote.source
          }
        />
      </Link>
    </span>
  );
}
