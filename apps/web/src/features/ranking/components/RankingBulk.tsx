'use client';
// The review table's bulk bar and selection scope (AIV-P1-036; split out of RankingTable.tsx in the ranking redesign,
// deviations listed there): the selection keeps rows on every page, the bar says how many selected are not on this
// page, "Select all N matching" ticks every row the filters match and "Clear selection" empties it.

import { useTranslations } from '@credalent/i18n/react';
import { BulkActionBar, Button } from '@credalent/ui';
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
  const action = (id: string, label: string, preview: BulkPreview['action'], disabled = false) => ({
    id,
    label,
    disabled,
    preview: (ids: readonly string[]) => ({ action: preview, ids }),
  });
  return (
    <div className="flex flex-col gap-2">
      <BulkActionBar<BulkPreview>
        label={t('bulk.label')}
        selectedIds={selection.selectedIds}
        selectedLabel={t('bulk.selected', { count })}
        hiddenLabel={selection.notShown > 0 ? t('bulk.notShown', { count: selection.notShown }) : undefined}
        actions={[
          ...(choose ? [action('chooseForInterview', t('bulk.choose'), 'choose')] : []),
          ...(pack ? [action('addToPack', t('bulk.pack'), 'pack')] : []),
          ...(request
            ? [
                action(
                  'requestEvidence',
                  count > MAX_REQUEST ? t('bulk.requestTooMany', { max: MAX_REQUEST }) : t('bulk.request'),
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
      />
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {matched < ready.matching.length && (
            <Button variant="ghost" onClick={selection.onSelectMatching}>
              {t('bulk.selectMatching', { count: ready.matching.length })}
            </Button>
          )}
          <Button variant="ghost" onClick={() => selection.onSelectedIdsChange([])}>
            {t('bulk.clear')}
          </Button>
        </div>
      )}
    </div>
  );
}
