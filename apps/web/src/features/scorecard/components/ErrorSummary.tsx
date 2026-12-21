'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import type { Ready } from './Scorecard.tsx';

/**
 * A refused submit's fixes (AIV-P1-288): each rated competency with no note, as a button that opens its note; and that
 * the draft is saved, beside the error rather than instead of it.
 */
export function ErrorSummary({ view, onFix }: { view: Ready; onFix: (competencyId: string) => void }) {
  const t = useTranslations();
  const names = new Map(view.competencies.map((c) => [c.competencyId, c.name]));
  return (
    <Card tone="inset" contentClassName="flex flex-col gap-2">
      <ul aria-label={t('scorecard.toFix')} className="flex flex-col gap-2">
        {view.noNote.map((id) => (
          <li key={id}>
            <button
              type="button"
              className="inline-flex min-h-11 items-center text-start text-body text-text underline underline-offset-2"
              onClick={() => onFix(id)}
            >
              {t('scorecard.fixNote', { name: names.get(id) ?? '' })}
            </button>
          </li>
        ))}
      </ul>
      {view.saving === 'saved' && <p className="text-meta text-text-2">{t('scorecard.saved')}</p>}
    </Card>
  );
}
