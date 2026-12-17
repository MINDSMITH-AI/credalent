'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, PreviewBanner } from '@credalent/ui';
import type { FirstPassRowView } from '../domain/firstPass.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

// AIV-P1-496: "Run first pass" for one candidate whose CV is read and who has none (no artboard draws it). The shared
// inline PreviewBanner names the candidate; nothing changes until a person confirms (AGENTS.md 1.5).

export function RunFirstPass({ row, view }: { row: CandidateRow; view: FirstPassRowView }) {
  const t = useTranslations('ranking.firstPass');
  const tConfirm = useTranslations('mcp.confirm');
  const tRank = useTranslations('ranking');
  const target = row.firstPass;
  if (!target) return null;
  const name = labelName(row, tRank('unnamed'), tRank('nameNotReadFile', { file: row.fileName ?? '' }));
  if (view.queued.has(target.candidateId))
    return <output className="basis-full text-meta text-text-2">{t('queued')}</output>;
  return (
    <>
      <Button
        size="compact"
        aria-expanded={view.openFor === target.candidateId}
        aria-label={t('runFor', { name })}
        onClick={() => view.onOpen({ ...target, name: row.name })}
      >
        {t('run')}
      </Button>
      {view.openFor === target.candidateId && (
        <div className="basis-full">
          <PreviewBanner
            level={3}
            title={t('title', { name })}
            consequence={`${t('body')} ${tConfirm('nothingChanges')}`}
            confirmLabel={t('confirm')}
            pendingLabel={t('pending')}
            cancelLabel={t('cancel')}
            errorMessage={t('failed')}
            onConfirm={view.onConfirm}
            onCancel={view.onCancel}
          >
            {null}
          </PreviewBanner>
        </div>
      )}
    </>
  );
}
