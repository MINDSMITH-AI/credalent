'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { useCvRetryController } from '@/features/evidence-profile';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { RankedList } from '@/features/ranking/components/RankedList.tsx';
import { RankingOverview } from '@/features/ranking/components/RankingOverview.tsx';
import { RankingTable } from '@/features/ranking/components/RankingTable.tsx';
import { StageChart } from '@/features/ranking/components/StageChart.tsx';
import { liveRows, scoredAtOf, type RankingData } from '@/features/ranking/domain/ranking.ts';
import { parseSelected } from '@/features/ranking/domain/selection.ts';
import { needingEvidence } from '@/features/ranking/domain/simple.ts';
import { useChooseController } from '@/features/ranking/hooks/useChooseController.ts';
import { useDuplicatesController } from '@/features/ranking/hooks/useDuplicatesController.ts';
import { usePackController } from '@/features/ranking/hooks/usePackController.ts';
import { useRankingController } from '@/features/ranking/hooks/useRankingController.ts';
import { dropInviteFromUrl } from '@/features/ranking/services/selectionUrl.ts';
import { RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

export function Ranking({
  canSendEvidence,
  followUpPolicy,
  ...data
}: RankingData & { canSendEvidence: boolean; followUpPolicy: FollowUpPolicy }) {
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
  const retry = useCvRetryController(scoredAtOf(data.rows));
  const removal = useRemoveFromJobController();
  // Removed applications (AIV-P1-465) leave the head and the ranked list; the table's Stage filter shows them.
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
  // "Invite to interview" puts one application into the shared choose preview (AIV-P1-114): nothing changes until a
  // person confirms with a reason, and nobody is contacted.
  const onInvite = canChoose ? (id: string) => choose.onPreview([id]) : undefined;
  // The drafts are the selected people's, in rank order; nothing is sent until a person confirms (AGENTS.md 1.5).
  const openRequest =
    data.bulkActions.includes('requestEvidence') && data.jobTitle !== undefined
      ? (rows: typeof data.rows) => request.onOpen(rows.map((row) => ({ candidateId: row.personId, name: row.name })))
      : undefined;
  // The head's "Request evidence" (AIV-P1-510, AIV-P1-277) asks those needing more evidence. The other previews close
  // first, as the bulk bar does, so the view never has two Confirm buttons.
  const asked = needingEvidence(live);
  const requestNeeded =
    openRequest && asked.length > 0
      ? () => {
          choose.onCancel();
          pack.onCancel();
          void openRequest(asked);
        }
      : undefined;

  // AIV-P1-510, R-Ranking 5.1: the head, the assistant strip and the Kpis, the ranked candidates, then the full table
  // with its filters and bulk actions (deviations on RankedList).
  return (
    <div className="flex min-w-0 flex-col gap-6 self-stretch">
      {/* The job header draws no heading here (AIV-P1-530), so without the overview the page still asks its question. */}
      {data.awaitingRubric && <h2 className="text-title text-text">{t('board.title')}</h2>}
      {!data.awaitingRubric && (
        <>
          <RankingOverview
            jobTitle={data.jobTitle}
            rows={live}
            compareTopHref={view.compareTopHref}
            onRequestEvidence={requestNeeded}
            asked={asked.length}
            skills={data.competencies?.length}
            // One primary button per view: while a preview is open, its Confirm is (AIV-P1-332).
            primary={
              choose.preview === null && pack.preview === null && request.status === 'idle' && removal.preview === null
            }
            onAsk={ask ?? undefined}
          />
          <RankedList
            jobId={data.jobId}
            rows={live}
            openId={view.panelId}
            onOpenChange={view.onPanelChange}
            onChoose={onInvite}
          />
        </>
      )}
      {/* The table's own rows and filters. With nobody assessed it says so, as the table does; "the filters match nobody" needs someone assessed (no rows then means filtered out). */}
      {data.canRemove && <RemoveFromJob view={removal} />}
      {!data.awaitingRubric && <StageChart rows={view.rows} anyAssessed={view.assessed > 0} />}
      <RankingTable
        view={view}
        duplicates={duplicates}
        choose={
          canChoose
            ? {
                ...choose,
                onPreview: (ids) => {
                  removal.onCancel();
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
                  openRequest(data.rows.filter((row) => ids.includes(row.id)));
                },
                onCancel: request.onCancel,
                preview: <EvidenceRequestPreview view={request} />,
              }
            : undefined
        }
        // A row offers "Try again" only where the server put a retry on its CV (admins and recruiters).
        retry={retry}
        remove={
          data.canRemove
            ? {
                onRemove(row) {
                  // One preview at a time: one Confirm button in the view (AGENTS.md 4).
                  choose.onCancel();
                  pack.onCancel();
                  request.onCancel();
                  removal.onOpen([target(row)]);
                },
                onRestore: (row) => removal.onRestore(target(row)),
                pending: removal.pending,
              }
            : undefined
        }
      />
    </div>
  );
}
