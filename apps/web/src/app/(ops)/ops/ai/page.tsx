import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { Suspense } from 'react';
import {
  AiCost,
  AiFilters,
  AiLater,
  AiQuality,
  AiReleases,
  AiSectionLoading,
} from '@/features/ops/components/AiReport.tsx';
import {
  aiCostView,
  aiPeriod,
  aiQualityView,
  aiReleaseView,
  parseAiAddress,
  type AiPeriod,
} from '@/features/ops/domain/ai.ts';
import { aiCostReads, aiQualityReads, aiWorkspaces, platformOperator, releaseReads } from '@/server/operator';
import { AiSectionErrorClient } from './AiSectionErrorClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('quality.view');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.ai.title') };
}

type Read<T> = Promise<{ ok: true; value: T } | { ok: false }>;
/** A read that fails leaves its own section saying so; the others are shown. The error type only (AGENTS.md 1.2). */
const settled = <T,>(section: string, read: Promise<T>): Read<T> =>
  read.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => {
      // A 403 or a redirect is not a failed read: it goes on to the framework.
      unstable_rethrow(error);
      log.warn(
        { area: 'ops', section, 'error.type': error instanceof Error ? error.name : 'unknown' },
        'ai section unavailable',
      );
      return { ok: false as const };
    },
  );

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// AI quality, cost and use (AIV-P2-253, ADR-012): what the AI ledger, the verdicts on AI output and the release read say
// for a period and a workspace. Counts and rates only. Each section reads on its own behind a Suspense, so one that
// fails or is slow leaves the rest. The period and workspace live in the address as `?days=30&workspace=<opaque id>`.
export default async function AiPage({ searchParams }: PageProps<'/ops/ai'>) {
  await platformOperator('quality.view');
  const [t, params, workspaces] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    searchParams,
    aiWorkspaces(),
  ]);
  const address = parseAiAddress(
    { days: first(params['days']), workspace: first(params['workspace']) },
    workspaces.map((workspace) => workspace.id),
  );
  const period = aiPeriod(new Date(), address.days);
  // Started together; each section waits for what it shows.
  const quality = settled('quality', aiQualityReads(period));
  const releases = settled('releases', releaseReads());
  const cost = settled('cost', aiCostReads(period));
  const shown = { period, workspaceId: address.workspaceId };
  return (
    <>
      <PageHeader title={t('ops.ai.title')} />
      <div className="flex flex-col gap-8">
        <AiFilters address={address} period={period} workspaces={workspaces} />
        <Suspense fallback={<AiSectionLoading section="quality" />}>
          <QualitySection quality={quality} releases={releases} {...shown} />
        </Suspense>
        <Suspense fallback={<AiSectionLoading section="releases" />}>
          <ReleasesSection quality={quality} releases={releases} workspaceId={address.workspaceId} />
        </Suspense>
        <Suspense fallback={<AiSectionLoading section="cost" />}>
          <CostSection cost={cost} {...shown} />
        </Suspense>
        <AiLater />
      </div>
    </>
  );
}

type Shown = { period: AiPeriod; workspaceId: string | null };
type Quality = Read<Awaited<ReturnType<typeof aiQualityReads>>>;
type Releases = Read<Awaited<ReturnType<typeof releaseReads>>>;

async function QualitySection({
  quality,
  releases,
  period,
  workspaceId,
}: Shown & { quality: Quality; releases: Releases }) {
  const [calls, released] = await Promise.all([quality, releases]);
  if (!calls.ok) return <AiSectionErrorClient section="quality" />;
  // Without the release read, "Overridden" and "Scores moved" read "Not yet available"; its own section says it failed.
  return <AiQuality view={aiQualityView(calls.value, released.ok ? released.value : null, period, workspaceId)} />;
}

async function ReleasesSection({
  quality,
  releases,
  workspaceId,
}: {
  quality: Quality;
  releases: Releases;
  workspaceId: string | null;
}) {
  const [calls, released] = await Promise.all([quality, releases]);
  if (!released.ok) return <AiSectionErrorClient section="releases" />;
  return <AiReleases rows={aiReleaseView(released.value, calls.ok ? calls.value : null, workspaceId)} />;
}

async function CostSection({
  cost,
  period,
  workspaceId,
}: Shown & { cost: Read<Awaited<ReturnType<typeof aiCostReads>>> }) {
  const read = await cost;
  if (!read.ok) return <AiSectionErrorClient section="cost" />;
  return <AiCost view={aiCostView(read.value, period, workspaceId)} />;
}
