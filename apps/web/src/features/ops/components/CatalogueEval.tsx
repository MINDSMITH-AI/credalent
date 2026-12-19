'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, StatusBadge, ValueBasis, type StatusBadgeStatus } from '@credalent/ui';
import { Play } from 'lucide-react';
import type { CatalogueEvalViewModel, EvalView } from '../domain/catalogueEval.ts';
import { RefusalText } from './CatalogueFormParts.tsx';

/*
 * The AI eval of the live version (AIV-P2-048, 136), from the console spec (operator-console.md); there is no artboard.
 * A check only: it gates nothing since a save is live at once.
 */

const BADGES: Record<EvalView['status'], StatusBadgeStatus> = {
  not_run: 'informational',
  running: 'informational',
  passed: 'supported',
  failed: 'contradiction',
  stale: 'needsValidation',
  error: 'contradiction',
};

/** The draft's eval state as icon and word; the console home shows it too (AIV-P2-051). */
export function EvalStatusBadge({ status }: Pick<EvalView, 'status'>) {
  const t = useTranslations('ops.catalogue.editor.eval');
  return <StatusBadge status={BADGES[status]} label={t(`status.${status}`)} />;
}

export function CatalogueEval({ eval: model }: { eval: CatalogueEvalViewModel }) {
  const t = useTranslations('ops.catalogue.editor.eval');
  const timeZone = useTimeZone();
  const { view, error } = model;
  return (
    <Card title={t('title')} level={2}>
      <div className="flex flex-col gap-4">
        {/* A live region, so "Eval passed" or "Eval failed" is announced when the page reloads with the result. */}
        <output className="flex flex-wrap items-center gap-3">
          <EvalStatusBadge status={view.status} />
          {(view.status === 'passed' || view.status === 'failed') && (
            <span className="text-meta text-text-2">
              {t('ranAt', { at: view.finishedAt, timeZone: zoneLabel(timeZone) })}
            </span>
          )}
        </output>
        {view.status !== 'passed' && view.status !== 'failed' && (
          <p className="text-body text-text">{t(`message.${view.status}`)}</p>
        )}
        {(view.status === 'passed' || view.status === 'failed') && (
          <>
            {view.uncovered.length > 0 && (
              <p className="text-body font-bold text-text">{t('uncovered', { keys: view.uncovered.join(', ') })}</p>
            )}
            {view.tasks.map(({ task, metrics }) => (
              <section key={task} className="flex flex-col gap-2">
                <h3 className="text-body font-bold text-text">{t(`tasks.${task}`)}</h3>
                <dl className="flex flex-col gap-1">
                  {metrics.map(({ key, percent }) => (
                    <div key={key} className="flex flex-wrap items-center gap-2">
                      <dt className="text-body text-text-2">{t(`metric.${key}`)}</dt>
                      <dd className="flex items-center gap-2 font-bold text-text tabular-nums">
                        {t('percent', { value: percent })}
                        <ValueBasis basis="observed" label={t('observed')} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            {view.failedCases.length > 0 && (
              <div className="flex flex-col gap-1">
                <h3 className="text-body font-bold text-text">{t('failedCases')}</h3>
                <ul className="flex flex-wrap gap-2">
                  {view.failedCases.map((id) => (
                    <li key={id} className="font-mono text-meta text-text-2">
                      {id}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-body font-bold text-err-text">
            <RefusalText error={error} />
          </p>
        )}
      </div>
    </Card>
  );
}

/** "Run the eval": the evaluations page's one primary, in its footer bar (AIV-P1-683). */
export function RunEvalButton({ eval: { view, pending, onRun } }: { eval: CatalogueEvalViewModel }) {
  const t = useTranslations('ops.catalogue.editor.eval');
  return (
    <Button variant="primary" onClick={() => void onRun()} disabled={pending || view.status === 'running'}>
      <Play aria-hidden="true" className="size-4" />
      {pending ? t('requesting') : t('run')}
    </Button>
  );
}
