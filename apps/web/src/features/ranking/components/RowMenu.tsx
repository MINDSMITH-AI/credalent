'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IconButton, Menu, type MenuItem } from '@credalent/ui';
import { ArrowRight, FileSearch, FolderPlus, RefreshCw, RotateCcw, UserMinus } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { Reread } from '@/features/evidence-profile';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { RereadView } from '@/features/evidence-profile/domain/reread.ts';
import type { PlanNextView } from '@/features/interviews/domain/interviews.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';
import { useNextStep } from './NextActionCell.tsx';

// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
// AIV-P1-477 deviation: nor "Add to decision pack", which opens the bulk bar's own preview for the one row.
/**
 * "More actions" (AIV-P1-332, as AIV-P1-319 did for interviews): the shared IconButton, its tooltip naming what it holds,
 * opens the row's next step (AIV-P1-685: no loose button in the row, so every row is one height) and, for admins and recruiters,
 * "Re-assess" (the details open from the row's arrow, AIV-P1-692). The shared Menu opens over the table, so the row never
 * grows and the table's scroll box never clips it (AIV-P1-672).
 */
export function RowMenu({
  row,
  jobId,
  retry,
  rereadView,
  onInvite,
  onRequest,
  planNext,
  onRestore,
  restoring,
  onRemove,
  onAddToPack,
}: {
  row: CandidateRow;
  jobId: string;
  retry?: CvRetryView | undefined;
  /** "Re-read CV and links" (AIV-P1-703): its preview and outcome; a row offers it only where the server put it. */
  rereadView?: RereadView | undefined;
  /** The next step's previews (AIV-P1-266, AIV-P1-264); absent for a member who may not take them. */
  onInvite?: (() => void) | undefined;
  onRequest?: (() => void) | undefined;
  /** Plans the round the next step names, then opens Interviews (AIV-P1-799). */
  planNext?: PlanNextView | undefined;
  /** "Restore to job" on a removed row (AIV-P1-465): puts it back at once, as an undo; the page says so after. */
  onRestore?: (() => void) | undefined;
  restoring?: boolean | undefined;
  /** "Remove from job" (AIV-P1-465): opens its preview; given only for a removable row to an admin or recruiter. */
  onRemove?: (() => void) | undefined;
  /** "Add to decision pack" (AIV-P1-477): opens the bulk bar's preview for this one row; for members who may add. */
  onAddToPack?: (() => void) | undefined;
}) {
  const t = useTranslations('ranking');
  const tRemove = useTranslations('removeFromJob');
  const tReread = useTranslations('rereadCv');
  const name = labelName(row, t('unnamed'), t('nameNotRead'));
  const target = row.reassess;
  const reread = row.reread;
  const problem = target && retry?.problemFor(target);
  const icon = 'size-4';
  const step = useNextStep(row, jobId);
  const after = step?.planAfter;
  const plan = after && planNext && (() => planNext.onPlan(after));
  const stepAction =
    step?.handler === 'invite' ? onInvite : step?.handler === 'request' ? onRequest : plan || undefined;
  const items: MenuItem[] = [
    // SAFETY: invite and request only open their previews (AGENTS.md 1.5); Restore undoes a removal (AIV-P1-465).
    ...(row.removal
      ? onRestore
        ? [
            {
              id: 'restore',
              label: tRemove(restoring ? 'restoring' : 'restore'),
              name: tRemove('restoreFor', { name }),
              icon: <RotateCcw className={icon} />,
              disabled: restoring,
              onSelect: onRestore,
            },
          ]
        : []
      : step && (stepAction || !step.handler)
        ? [
            {
              id: 'next',
              label: step.label,
              name: step.name,
              icon: <ArrowRight className={icon} />,
              // Each href is built from opaque ids, which typed routes cannot check.
              ...(stepAction
                ? { onSelect: stepAction, disabled: Boolean(plan && planNext?.pending) }
                : { link: <Link href={step.href as Route} aria-label={step.name} /> }),
            } as MenuItem,
          ]
        : []),
    // Re-runs the evidence mapping while the job runs; the score changes only if the new mapping moves it.
    ...(target && retry
      ? [
          {
            id: 'reassess',
            label: t('reassess'),
            name: t('reassessFor', { name }),
            icon: <RefreshCw className={icon} />,
            disabled: retry.pending,
            onSelect: () => retry.onRetry(target),
          },
        ]
      : []),
    // SAFETY: only opens the preview; the read is asked for on its Confirm (AGENTS.md 1.5, AIV-P1-703).
    ...(reread && rereadView
      ? [
          {
            id: 'reread',
            label: tReread('action'),
            name: tReread('actionFor', { name }),
            icon: <FileSearch className={icon} />,
            // A read already going is not asked for twice.
            disabled: rereadView.pending || reread.running,
            onSelect: () => rereadView.onOpen(reread.target),
          },
        ]
      : []),
    // SAFETY: only opens the preview; nothing changes until a person confirms (AGENTS.md 1.5).
    ...(onAddToPack
      ? [
          {
            id: 'pack',
            label: t('rowMenu.addToPack'),
            name: t('rowMenu.addToPackFor', { name }),
            icon: <FolderPlus className={icon} />,
            onSelect: onAddToPack,
          },
        ]
      : []),
    // SAFETY: only opens the preview; nothing changes until a person confirms with a reason (AGENTS.md 1.5).
    ...(onRemove
      ? [
          {
            id: 'remove',
            label: tRemove('action'),
            name: tRemove('actionFor', { name }),
            icon: <UserMinus className={icon} />,
            onSelect: onRemove,
          },
        ]
      : []),
  ];
  // Nothing to hold: no score to show competencies for, and no other action for this member.
  if (items.length === 0) return null;
  return (
    // Beside the button, never under it: what came of a re-assess or re-read must not make the row taller (AIV-P1-787).
    <div className="flex items-center justify-end gap-2 [&_output]:line-clamp-2 [&_output]:max-w-40 [&_output]:text-start [&_output]:whitespace-normal">
      {reread && rereadView && <Reread state={reread} name={name} view={rereadView} />}
      {problem && (
        <output title={t(`reassessProblem.${problem}`)} className="text-meta text-text-2">
          {t(`reassessProblem.${problem}`)}
        </output>
      )}
      {target && retry?.queuedFor(target) && (
        <output title={t('reassessQueued')} className="text-meta text-text-2">
          {t('reassessQueued')}
        </output>
      )}
      <Menu
        trigger={
          <IconButton
            variant="ghost"
            label={t('rowMenu.tooltip', {
              reassess: String(Boolean(target && retry)),
              pack: String(Boolean(onAddToPack)),
              reread: String(Boolean(reread && rereadView)),
              remove: String(Boolean(onRemove)),
            })}
            aria-label={t('rowMenu.label', { name })}
            icon={
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-4">
                <circle cx="5" cy="12" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="19" cy="12" r="1.75" />
              </svg>
            }
          />
        }
        items={items}
      />
    </div>
  );
}
