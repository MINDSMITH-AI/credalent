import { useTranslations } from '@credalent/i18n/react';
import { Card, ValueBasis } from '@credalent/ui';

/**
 * "How values are labelled" on the Main artboard (AIV-P2-025): each value-basis marker and what it means. Deviation
 * (AIV-P2-220, a safety rule): for a recruiter in a group it first says what the figures cover, "Your group's jobs".
 */
export function ValueLegend({ groupJobsOnly = false }: { groupJobsOnly?: boolean | undefined }) {
  const t = useTranslations('value.legend');
  const tValue = useTranslations('value');
  const tBasis = useTranslations('insights.basis');
  return (
    <Card tone="inset" contentClassName="flex flex-wrap items-center gap-x-5 gap-y-2">
      {groupJobsOnly && <span className="basis-full text-meta font-bold text-text">{tValue('groupJobs')}</span>}
      <span className="text-meta font-bold text-text-2">{t('title')}</span>
      {(['observed', 'baseline', 'projection'] as const).map((basis) => (
        <span key={basis} className="flex items-center gap-2">
          <ValueBasis basis={basis} label={tBasis(basis)} />
          <span className="text-meta text-text-2">{t(basis)}</span>
        </span>
      ))}
    </Card>
  );
}
