'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { FactAsk } from '@credalent/evidence';
import { Card, Tile } from '@credalent/ui';
import { BriefcaseBusiness } from 'lucide-react';
import { useId } from 'react';
import { PracticalDetails } from '@/features/candidate-apply';
import type { PortalModel } from '../domain/portal.ts';

// AIV-P2-163: the request form's "Practical facts" block on the upload page. Deviations: Portal.dc.html draws only the
// competency items; the block takes the artboard's item card (its tile, numbered title and guidance line) with the
// candidate's shared "Practical details" fields (44 px, each saying why it is asked), only the parts the recruiter
// asks. Every field is optional, and the guidance says nothing here is scored. The answers go with "Send to the hiring
// team" only, so "Save and finish later" does not keep them (a shortcut in usePortalController).

export function PortalFacts({ n, asks, model }: { n: number; asks: FactAsk[]; model: PortalModel }) {
  const t = useTranslations('portal.facts');
  const id = useId();
  return (
    <Card as="section" aria-labelledby={`${id}-title`} contentClassName="flex flex-col gap-3.5">
      <div className="flex items-center gap-3">
        <Tile>
          <BriefcaseBusiness className="size-4.5" />
        </Tile>
        <h2 id={`${id}-title`} className="font-display text-section text-text">
          {t('title', { n })} <span className="text-meta font-normal text-text-2">{t('optional')}</span>
        </h2>
      </div>
      <p className="text-text-2">{t('hint')}</p>
      <PracticalDetails
        id={`${id}-facts`}
        draft={model.facts}
        errors={model.factsErrors}
        onChange={model.onFacts}
        asks={asks}
        disabled={model.preview}
      />
    </Card>
  );
}
