'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PlanNextProblem } from '@/features/interviews/components/PlanNextRound.tsx';
import { usePlanNextController } from '@/features/interviews/hooks/usePlanNextController.ts';
import { useEffect } from 'react';
import { useAskAssistant } from '@/features/assistant';
import type { CalibrateCard } from '@/features/calibrate/domain/calibrate.ts';
import { CalibrateButton, CalibrateWithAi } from '@/features/calibrate/components/CalibrateWithAi.tsx';
import { useDraftController } from '@/features/calibrate/hooks/useDraftController.ts';
import { useCvRetryController, useRereadController } from '@/features/evidence-profile';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { AssessPreview } from '@/features/ranking/components/AssessFully.tsx';
import { RankingSummary, type SummaryRequest } from '@/features/ranking/components/RankingSummary.tsx';
import { RankingTable } from '@/features/ranking/components/RankingTable.tsx';
import { StageComparison } from '@/features/ranking/components/StageComparison.tsx';
import { liveRows, scoredAtOf, type RankingData } from '@/features/ranking/domain/ranking.ts';
import { parseSelected } from '@/features/ranking/domain/selection.ts';
import { needingEvidence } from '@/features/ranking/domain/simple.ts';
import { useChooseController } from '@/features/ranking/hooks/useChooseController.ts';
import { useDuplicatesController } from '@/features/ranking/hooks/useDuplicatesController.ts';
import { usePackController } from '@/features/ranking/hooks/usePackController.ts';
import { useAssessFullyController } from '@/features/ranking/hooks/useAssessFullyController.ts';
import { useRankingController } from '@/features/ranking/hooks/useRankingController.ts';
import { dropInviteFromUrl } from '@/features/ranking/services/selectionUrl.ts';
import { RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

/** The preview's cards are the people the draft asked about, as the ranking lists them. */
const drafted = (rows: RankingData['rows'], cards: { candidateId: string }[]): CalibrateCard[] =>
  cards.flatMap(({ candidateId }) => {
    const row = rows.find((r) => r.personId === candidateId);
    return row?.score
      ? [
          {
            candidateId,
            rank: row.score.rank,
            name: row.name,
            backedScore: row.score.backedScore,
            reason: null,
            view: null,
            text: '',
            others: [],
          },
        ]
      : [];
  });

// Deviation from R-Ranking (owner, 19 Dec 2026): a secondary "Calibrate with AI" above the table, since Calibrate left the
// step bar; the artboard draws none.
export function Ranking({
  canSendEvidence,
  followUpPolicy,
  canCalibrate = false,
  ...data
}: RankingData & {
  canSendEvidence: boolean;
  followUpPolicy: FollowUpPolicy;
  /** This member may draft calibration views with AI here: the button is drawn. */
  canCalibrate?: boolean;
}) {
  const t = useTranslations('ranking');
  const view = useRankingController(data);
  // Null for members who may not ask: the head then draws no assistant strip.
  const ask = useAskAssistant();
  const clearSelection = () => view.selection?.onSelectedIdsChange([]);
  // My desk's "Invite all N" (AIV-P1-266) opens the preview for those of the job's applications: nothing changes until a
  // person confirms with a reason.
  const invite = parseSelected(useSearchParams().get('invite'), data.rows);
  const choose = useChooseController(data, t('choose.defaultReason'), clearSelection, undefined, invite);
  useEffect(dropInviteFromUrl, []);
  const pack = usePackController(
    data,
    t('pack.defaultReason'),
    data.jobTitle ? t('pack.defaultName', { job: data.jobTitle }) : '',
    clearSelection,
  );
  const draft = useDraftController(
    data.jobId,
    '',
    () => undefined,
    undefined,
    (id) => liveRows(data.rows).some((row) => row.personId === id && row.score),
  );
  const retry = useCvRetryController(scoredAtOf(data.rows));
  const reread = useRereadController(data.rows.flatMap((row) => row.reread ?? []));
  const removal = useRemoveFromJobController();
  const router = useRouter();
  const planNext = usePlanNextController(() => router.push('/app/interviews'));
  const assess = useAssessFullyController();
  // Removed applications (AIV-P1-465) leave the summary and its counts; the table's Stage filter shows them.
  const live = liveRows(data.rows);
  const target = (row: (typeof data.rows)[number]) => ({
    applicationId: row.id,
    candidateId: row.personId,
    jobId: data.jobId,
    jobTitle: data.jobTitle ?? '',
    name: row.name,
  });
  const duplicates = useDuplicatesController(data.jobId);
  const request = useEvidenceRequestController({
    jobId: data.jobId,
    jobTitle: data.jobTitle ?? '',
    canSend: canSendEvidence,
    policy: followUpPolicy,
    onSent: clearSelection,
  });
  // Each offered only when the server gave this member the action (admins and recruiters, AGENTS.md 1.3).
  const canChoose = data.bulkActions.includes('chooseForInterview');
  // The drafts are the selected people's, in rank order; nothing is sent until a person confirms (AGENTS.md 1.5).
  const openRequest =
    data.bulkActions.includes('requestEvidence') && data.jobTitle !== undefined
      ? (rows: typeof data.rows) => request.onOpen(rows.map((row) => ({ candidateId: row.personId, name: row.name })))
      : undefined;
  // The summary's "Request evidence" (AIV-P1-510, AIV-P1-277): the ticked candidates when any are, else those needing
  // more evidence. The other previews close first, as the bulk bar does, so the view never has two Confirm buttons.
  const asked = needingEvidence(live);
  const selected = view.selection?.selectedIds ?? [];
  const openFor = (rows: typeof data.rows) => () => {
    choose.onCancel();
    pack.onCancel();
    removal.onCancel();
    assess.onCancel();
    void openRequest?.(rows);
  };
  const summaryRequest: SummaryRequest | undefined = !openRequest
    ? undefined
    : selected.length > 0
      ? { kind: 'selected', count: selected.length, onOpen: openFor(live.filter((row) => selected.includes(row.id))) }
      : asked.length > 0
        ? { kind: 'needed', asked: asked.length, onOpen: openFor(asked) }
        : undefined;

  // Ranking redesign (15 Dec 2026): the summary, then the one review table with its toolbar, filters, bulk actions and
  // row details, then the stage comparison (deviations on RankingSummary, RankingTable and StageComparison).
  return (
    <div className="flex min-w-0 flex-col gap-6 self-stretch">
      {/* The job header draws no heading here (AIV-P1-530), so without the summary the page still asks its question. */}
      {data.awaitingRubric && <h2 className="font-display text-section text-text">{t('board.title')}</h2>}
      {!data.awaitingRubric && (
        <RankingSummary
          rows={live}
          compareTopHref={view.compareTopHref}
          request={summaryRequest}
          skills={data.competencies?.length}
          // One primary button per view: while a preview is open, its Confirm is (AIV-P1-332).
          primary={
            choose.preview === null &&
            pack.preview === null &&
            request.status === 'idle' &&
            removal.preview === null &&
            assess.preview === null
          }
          onAsk={ask ?? undefined}
          calibrate={
            <>
              {data.canAddFromCandidates && (
                // Built from the job's opaque id, which typed routes cannot check.
                <Link
                  href={`/app/jobs/${data.jobId}/add-from-candidates` as Route}
                  className={buttonClassName('secondary')}
                >
                  {t('addFromCandidates')}
                </Link>
              )}
              {canCalibrate && <CalibrateButton draft={draft} />}
            </>
          }
        />
      )}
      {canCalibrate && <CalibrateWithAi six={drafted(live, draft.cards)} draft={draft} />}
      {data.canRemove && <RemoveFromJob view={removal} />}
      <AssessPreview view={assess} themHref={view.notAssessed.length > 0 ? '#not-assessed' : '#ranking-table-title'} />
      <PlanNextProblem view={planNext} />
      <RankingTable
        view={view}
        planNext={data.canRemove ? planNext : undefined}
        duplicates={duplicates}
        choose={
          canChoose
            ? {
                ...choose,
                onPreview: (ids) => {
                  removal.onCancel();
                  assess.onCancel();
                  choose.onPreview(ids);
                },
              }
            : undefined
        }
        pack={
          data.bulkActions.includes('addToPack')
            ? {
                ...pack,
                onPreview: (ids) => {
                  removal.onCancel();
                  assess.onCancel();
                  pack.onPreview(ids);
                },
              }
            : undefined
        }
        request={
          openRequest
            ? {
                onPreview: (ids) => {
                  removal.onCancel();
                  assess.onCancel();
                  openRequest(data.rows.filter((row) => ids.includes(row.id)));
                },
                onCancel: request.onCancel,
                preview: <EvidenceRequestPreview view={request} />,
              }
            : undefined
        }
        // A row offers "Try again" only where the server put a retry on its CV (admins and recruiters).
        retry={retry}
        reread={reread}
        assess={
          data.rows.some((row) => row.assess)
            ? {
                ...assess,
                onOpen: (targets, why) => {
                  // One preview at a time: one Confirm button in the view (AGENTS.md 4).
                  choose.onCancel();
                  pack.onCancel();
                  request.onCancel();
                  removal.onCancel();
                  assess.onOpen(targets, why);
                },
              }
            : undefined
        }
        remove={
          data.canRemove
            ? {
                onRemove(row) {
                  // One preview at a time: one Confirm button in the view (AGENTS.md 4).
                  choose.onCancel();
                  pack.onCancel();
                  request.onCancel();
                  assess.onCancel();
                  removal.onOpen([target(row)]);
                },
                onRestore: (row) => removal.onRestore(target(row)),
                pending: removal.pending,
              }
            : undefined
        }
      />
      {!data.awaitingRubric && <StageComparison rows={view.matching} all={live} anyAssessed={view.assessed > 0} />}
    </div>
  );
}
