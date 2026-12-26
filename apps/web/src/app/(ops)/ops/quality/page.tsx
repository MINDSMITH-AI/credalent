import { evalSummary } from '@credalent/ai/eval-summary';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { QualityReport } from '@/features/ops/components/QualityReport.tsx';
import { evalView } from '@/features/ops/domain/evalResults.ts';
import { qualityView } from '@/features/ops/domain/quality.ts';
import { PageHeader } from '@credalent/ui';
import { platformOperator, qualityReads } from '@/server/operator';
import { EvalClient } from './EvalClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('quality.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.quality.title') };
}

// Scoring quality (AIV-P1-127, ADR-012): AI feedback and interview outcomes counted per workspace and summed, counts and
// rates only. Below, the AI eval set's committed summary (AIV-P1-741). Loading and error: loading.tsx and error.tsx beside
// this page.
export default async function QualityPage() {
  await platformOperator('quality.view');
  const [t, all] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), qualityReads()]);
  return (
    <>
      <PageHeader title={t('ops.quality.title')} />
      <div className="flex flex-col gap-8">
        <QualityReport view={qualityView(all)} />
        <EvalClient view={evalView(evalSummary())} />
      </div>
    </>
  );
}
