'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Checkbox } from '@credalent/ui';
import { useId } from 'react';
import { FACT_PARTS } from '@/features/candidate-apply/domain/practicalDetails.ts';
import type { FactsBlockView } from '../domain/facts.ts';

// AIV-P2-163: the "Practical facts" block of one person's evidence request, inside the preview's PreviewConfirmCard.
// Deviations: no artboard draws it (EEvidence.dc.html draws the email, R-EvidenceRequest.dc.html the request without
// it; the ticket asks the owner to add it to the canvas). It follows the question editor beside it (RequestForm.tsx):
// a section heading, one line on what happens to the answers, and one shared Checkbox per fact; ticking one adds the
// block and unticking all removes it, each change saved on the draft at once, nothing sent until the card's confirm.

export function FactsBlock({ facts }: { facts: FactsBlockView }) {
  const t = useTranslations('evidenceRequests.form.facts');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-3 flex flex-col gap-1">
      <h3 id={titleId} className="text-meta font-bold text-text">
        {t('title')}
      </h3>
      <p className="text-meta text-text-2">{t('hint')}</p>
      <fieldset aria-labelledby={titleId} className="flex flex-wrap gap-x-6">
        {FACT_PARTS.map((part) => (
          <Checkbox
            key={part}
            label={t(`parts.${part}`)}
            checked={facts.chosen.includes(part)}
            disabled={facts.status === 'saving'}
            onChange={(event) => facts.onToggle(part, event.target.checked)}
          />
        ))}
      </fieldset>
      {/* Mounted empty, so a save is announced. */}
      <p
        aria-live="polite"
        className={facts.status === 'saved' ? 'text-meta text-text-2' : 'text-meta font-bold text-text'}
      >
        {facts.status !== null && facts.status !== 'saving' && t(`status.${facts.status}`)}
      </p>
    </section>
  );
}
