'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Agent, Button } from '@credalent/ui';
import { useRouter } from 'next/navigation';
import { useAskAssistant } from '@/features/assistant';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { NorthStarPanel } from '@/features/insights/components/NorthStarPanel.tsx';
import { NorthStarCard } from '@/features/insights/components/NorthStarCard.tsx';
import { SupportingMetrics } from '@/features/insights/components/SupportingMetrics.tsx';
import { DecisionsNeeded } from '@/features/insights/components/DecisionsNeeded.tsx';
import { ThinEvidence } from '@/features/insights/components/ThinEvidence.tsx';
import { ValueLegend } from '@/features/insights/components/ValueLegend.tsx';
import { nextStep, thinKey, type ThinRow, type ValueDashboard } from '@/features/insights/domain/value.ts';
import { needsYou } from '@/features/desk/domain/desk.ts';
import { useBaselineController, useRetry } from '@/features/insights/hooks/useBaselineController.ts';
import { DeskActionCards } from '../(desk)/DeskActionCards.tsx';

type Sending = { canSend: boolean; policy: FollowUpPolicy };

/**
 * A thin competency's "Request evidence" (AIV-P2-027): the evidence requests feature's own preview, for the
 * top-ranked candidates its real work does not back yet. Opening drafts the messages; nothing is sent until the
 * recruiter confirms in the preview ("Not sent yet").
 */
export function ThinDraft({ row, canSend, policy }: Sending & { row: ThinRow }) {
  const t = useTranslations('value.thin');
  const router = useRouter();
  const request = useEvidenceRequestController({
    jobId: row.jobId,
    jobTitle: row.jobTitle,
    canSend,
    policy,
    onSent: router.refresh,
  });
  return (
    <>
      <Button
        size="compact"
        aria-label={t('draftLabel', { competency: row.name, job: row.jobTitle })}
        // Only this competency (AIV-P1-455): without its id the draft asks about every open claim.
        onClick={() =>
          void request.onOpen(row.candidates.map((candidate) => ({ ...candidate, competencyId: row.competencyId })))
        }
      >
        {t('draft')}
      </Button>
      {request.status !== 'idle' && (
        <div className="basis-full">
          <EvidenceRequestPreview view={request} />
        </div>
      )}
    </>
  );
}

/** The value dashboard below its header (the legend, the cards and the tables), with its interactive parts: the baseline dialog, the metrics' "Try again" and each thin row's draft. */
export function ValueClient({
  data,
  canSendEvidence,
  followUpPolicy,
}: {
  data: ValueDashboard;
  canSendEvidence: boolean;
  followUpPolicy: FollowUpPolicy;
}) {
  const baseline = useBaselineController();
  const onRetry = useRetry();
  const t = useTranslations('value.agent');
  const onAsk = useAskAssistant();
  const { metrics } = data;
  const ready = metrics.status === 'ready' ? metrics : null;
  return (
    <div className="flex flex-col gap-6">
      {onAsk && (
        <Agent
          prompt={t('prompt')}
          suggestions={[{ id: 'measured', label: t('measured') }]}
          onSelect={() => onAsk(t('measured'))}
        />
      )}
      {ready && <NorthStarPanel reading={ready.northStar} />}
      <ValueLegend groupJobsOnly={ready?.groupJobsOnly} />
      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        {ready && (
          <NorthStarCard
            reading={ready.northStar}
            passLine={ready.passLine}
            // The baseline is the whole workspace's: a recruiter in a group reads it and cannot set it.
            baseline={ready.groupJobsOnly ? null : baseline}
            rounds={data.rounds}
          />
        )}
        <SupportingMetrics
          view={
            ready
              ? {
                  status: 'ready',
                  rows: ready.supporting.map((reading) => ({
                    reading,
                    next: nextStep(reading, {
                      declined: ready.declined,
                      thin: ready.thin.length,
                      waitingPacks: data.waitingPacks,
                    }),
                  })),
                }
              : { status: 'error', onRetry }
          }
        />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* My desk's own cards (AIV-P1-326), with "Send again"'s preview as on the desk. */}
        <DecisionsNeeded empty={!data.desk || needsYou(data.desk) === 0}>
          {data.desk && (
            <DeskActionCards
              embedded
              items={data.desk.you}
              clients={data.desk.clientsReceived}
              answered={data.desk.answered}
            />
          )}
        </DecisionsNeeded>
        <ThinEvidence
          rows={ready?.thin ?? null}
          drafts={
            new Map(
              ready?.thin.map((row) => [
                thinKey(row),
                <ThinDraft key={thinKey(row)} row={row} canSend={canSendEvidence} policy={followUpPolicy} />,
              ]),
            )
          }
        />
      </div>
    </div>
  );
}
