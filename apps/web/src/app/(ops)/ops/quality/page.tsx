import { MAP_TO_COMPETENCY_VERSION, RELEASED_TEMPLATE_VERSIONS } from '@credalent/ai';
import { evalSummary } from '@credalent/ai/eval-summary';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import Link from 'next/link';
import { QualityReport } from '@/features/ops/components/QualityReport.tsx';
import { evalView } from '@/features/ops/domain/evalResults.ts';
import { qualityMonths, qualityView, rankingView } from '@/features/ops/domain/quality.ts';
import { PageHeader } from '@credalent/ui';
import { alertLines, listModelChanges, platformOperator, qualityReads } from '@/server/operator';
import { AlertLinesClient } from './AlertLinesClient.tsx';
import { EvalClient } from './EvalClient.tsx';
import { ModelChangeClient } from './ModelChangeClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('quality.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.quality.title') };
}

// Scoring quality (AIV-P1-127, ADR-012): AI feedback and interview outcomes counted per workspace and summed, counts and
// rates only, with calibration agreement, overridden decisions and the alert lines (AIV-P5-024). Below, the AI eval
// set's committed summary (AIV-P1-741). Loading and error: loading.tsx and error.tsx beside this page. Last, the model
// change log an operator writes (AIV-P5-073).
export default async function QualityPage() {
  const { role } = await platformOperator('quality.view');
  const now = new Date();
  const [t, all, changes, lines] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    qualityReads(now),
    listModelChanges(),
    alertLines(),
  ]);
  const canRun = operatorMay(role, 'quality.run');
  // The log is newest first: the oldest entry naming the scoring prompt as sent today says when it was released.
  const sent = RELEASED_TEMPLATE_VERSIONS.find((v) => v.startsWith(`${MAP_TO_COMPETENCY_VERSION}+`));
  const released = changes.findLast((c) => sent && c.templateVersions.includes(sent))?.releasedOn ?? null;
  return (
    <>
      <PageHeader title={t('ops.quality.title')} />
      <div className="flex flex-col gap-8">
        {/* AIV-P2-253: verdicts by task, releases and cost have their own page. */}
        <p className="text-body text-text-2">
          <Link href="/ops/ai" className="text-brand-text underline underline-offset-2">
            {t('ops.quality.aiLink')}
          </Link>
        </p>
        <QualityReport
          view={qualityView(all)}
          ranking={rankingView(all, qualityMonths(now).keys, lines)}
          model={{ prompt: MAP_TO_COMPETENCY_VERSION, releasedOn: released }}
          alertLines={<AlertLinesClient lines={lines} canChange={canRun} />}
        />
        <EvalClient view={evalView(evalSummary())} />
        <ModelChangeClient entries={changes} released={RELEASED_TEMPLATE_VERSIONS} canWrite={canRun} />
      </div>
    </>
  );
}
