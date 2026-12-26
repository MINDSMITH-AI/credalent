'use client';
// The review table's bulk bar and selection scope (AIV-P1-036; split out of RankingTable.tsx in the ranking redesign,
// deviations listed there): the selection keeps rows on every page, the bar says how many selected are not on this
// page, "Select all N matching" ticks every row the filters match and "Clear selection" empties it. Both sit in the
// docked bar, so ticking a row never moves the table (owner, 18 Dec 2026). Each action is an icon and a short word, its
// full words the accessible name, so all seven fit one row at 1280 px; "All N" is its words only and "Clear selection" an
// icon button (AIV-P1-724).
// shortcut: with 51 or more selected and "All N" still offered, the longer reasons wrap the actions at 1280 px; shorten
// them if recruiters often select that many.

import { useTranslations } from '@credalent/i18n/react';
import { BulkActionBar, Button, IconButton } from '@credalent/ui';
import {
  ArrowLeftRight,
  FileQuestionMark,
  FolderPlus,
  MessageSquare,
  UserCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { MAX_COMPARE, MIN_COMPARE } from '@/features/compare/domain/compare.ts';
import { MAX_MESSAGE } from '@/features/message-candidates/domain/message.ts';
import type { ChooseView } from '../domain/choose.ts';
import type { PackView } from '../domain/pack.ts';
import { MAX_REQUEST } from '../domain/selection.ts';
import type { Ready, RequestEvidenceView } from './RankingTable.tsx';

/** What a bulk action hands the bar's onPreview: which action, and the ids it acts on. */
type BulkPreview = { action: 'choose' | 'pack' | 'request' | 'compare' | 'message'; ids: readonly string[] };

/** The bulk bar and the selection's scope: it keeps rows on every page, says how many are not shown, and clears. */
export function Bulk({
  ready,
  selection,
  choose,
  pack,
  request,
  open,
}: {
  ready: Ready;
  selection: NonNullable<Ready['selection']>;
  choose?: ChooseView | undefined;
  pack?: PackView | undefined;
  request?: RequestEvidenceView | undefined;
  open: (action: 'choose' | 'pack' | 'request', ids: readonly string[]) => void;
}) {
  const t = useTranslations('ranking');
  const count = selection.selectedIds.length;
  const matched = ready.matching.filter((row) => selection.selectedIds.includes(row.id)).length;
  const action = (
    id: string,
    label: string,
    shortLabel: string,
    Icon: LucideIcon,
    preview: BulkPreview['action'],
    disabled = false,
  ) => ({
    id,
    label,
    shortLabel,
    icon: <Icon aria-hidden="true" className="size-4" />,
    disabled,
    preview: (ids: readonly string[]) => ({ action: preview, ids }),
  });
  return (
    <BulkActionBar<BulkPreview>
      label={t('bulk.label')}
      selectedIds={selection.selectedIds}
      selectedLabel={t('bulk.selected', { count })}
      hiddenLabel={selection.notShown > 0 ? t('bulk.notShown', { count: selection.notShown }) : undefined}
      actions={[
        ...(choose
          ? [action('chooseForInterview', t('bulk.choose'), t('bulk.short.choose'), UserCheck, 'choose')]
          : []),
        ...(pack ? [action('addToPack', t('bulk.pack'), t('bulk.short.pack'), FolderPlus, 'pack')] : []),
        ...(request
          ? [
              action(
                'requestEvidence',
                count > MAX_REQUEST ? t('bulk.requestTooMany', { max: MAX_REQUEST }) : t('bulk.request'),
                count > MAX_REQUEST ? t('bulk.short.requestTooMany', { max: MAX_REQUEST }) : t('bulk.short.request'),
                FileQuestionMark,
                'request',
                count > MAX_REQUEST,
              ),
            ]
          : []),
        ...(selection.onMessage
          ? [
              action(
                'message',
                count > MAX_MESSAGE ? t('bulk.messageTooMany', { max: MAX_MESSAGE }) : t('bulk.message'),
                count > MAX_MESSAGE ? t('bulk.short.messageTooMany', { max: MAX_MESSAGE }) : t('bulk.message'),
                MessageSquare,
                'message',
                count > MAX_MESSAGE,
              ),
            ]
          : []),
        ...(selection.compare
          ? [
              action(
                'compare',
                t(`bulk.compare.${selection.compare}`, { min: MIN_COMPARE, max: MAX_COMPARE }),
                t(`bulk.short.compare.${selection.compare}`, { min: MIN_COMPARE, max: MAX_COMPARE }),
                ArrowLeftRight,
                'compare',
                selection.compare !== 'ready',
              ),
            ]
          : []),
      ]}
      // Compare and Message change nothing: each opens its page with the selected candidates, where Message's own
      // confirm card stands before anything is sent (AGENTS.md 1.5). The others open their previews.
      onPreview={({ action: chosen, ids }) =>
        chosen === 'compare'
          ? selection.onCompare()
          : chosen === 'message'
            ? selection.onMessage?.()
            : open(chosen, ids)
      }
    >
      {matched < ready.matching.length && (
        // No icon: its count says what it does, and the row has no room for one at 1280 px.
        <Button
          variant="ghost"
          aria-label={t('bulk.selectMatching', { count: ready.matching.length })}
          onClick={selection.onSelectMatching}
        >
          {t('bulk.short.selectMatching', { count: ready.matching.length })}
        </Button>
      )}
      <IconButton
        variant="ghost"
        label={t('bulk.clear')}
        icon={<X aria-hidden="true" className="size-4" />}
        onClick={() => selection.onSelectedIdsChange([])}
      />
    </BulkActionBar>
  );
}
