import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import { sourceRows, type SourceCounts } from '../domain/sourceCounts.ts';

/** "Where applications came from" (AIV-P3-018): received applications by source, observed. Never read by ranking. Deviation: no artboard draws it. */
export function SourceBreakdown({ counts }: { counts: SourceCounts }) {
  const t = useTranslations('applicationLinks.sources');
  const ts = useTranslations('addApplicants.sources');
  return (
    <Card title={t('title')} level={2}>
      <dl className="flex flex-col gap-1">
        {sourceRows(counts).map(({ source, count }) => (
          <div key={source} className="flex justify-between gap-4">
            <dt>{ts(source)}</dt>
            <dd>{count}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-border pt-1 font-semibold">
          <dt>{t('total')}</dt>
          <dd>{counts.total}</dd>
        </div>
      </dl>
      <p className="mt-2 text-meta text-text-2">{t('basis')}</p>
    </Card>
  );
}
