'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, PreviewBanner } from '@credalent/ui';
import { useEffect, useRef } from 'react';
import type { FirstPassRowView } from '../domain/firstPass.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

// AIV-P1-496: "Run first pass" for one candidate whose CV is read and who has none (no artboard draws it). The shared
// inline PreviewBanner names the candidate; nothing changes until a person confirms (AGENTS.md 1.5).

export function RunFirstPass({ row, view }: { row: CandidateRow; view: FirstPassRowView }) {
  const t = useTranslations('ranking.firstPass');
  const tConfirm = useTranslations('mcp.confirm');
  const tRank = useTranslations('ranking');
  const tInbox = useTranslations('inbox.firstPassRun');
  const target = row.firstPass;
  const result = useRef<HTMLOutputElement>(null);
  const queued = target ? view.queued.has(target.candidateId) : false;
  const refused = target ? view.refused.has(target.candidateId) : false;
  // The button is gone once queued: focus moves to the result, which is announced as it is filled (WCAG 2.4.3, 4.1.3).
  useEffect(() => {
    if (queued || refused) result.current?.focus();
  }, [queued, refused]);
  if (!target) return null;
  const name = labelName(row, tRank('unnamed'), tRank('nameNotReadFile', { file: row.fileName ?? '' }));
  return (
    <>
      <output ref={result} tabIndex={-1} className="basis-full text-meta text-text-2">
        {queued ? t('queued') : refused ? tInbox('refused') : ''}
      </output>
      {!queued && (
        <Button
          size="compact"
          aria-expanded={view.openFor === target.candidateId}
          aria-label={t('runFor', { name })}
          onClick={() => view.onOpen({ ...target, name: row.name })}
        >
          {t('run')}
        </Button>
      )}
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
