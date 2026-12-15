'use client';

import { useTranslations } from '@credalent/i18n/react';
import { BrandScope, BrandStrip, BrandTile, Card } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import { initials } from '@/features/shell/domain/shell.ts';
import type { ShortlistMember } from '../domain/send.ts';

// AIV-P1-268: board S.6's "What Huda sees" (docs/01-design/artboards/SimplePack.dc.html), drawn from the draft in the
// browser: nothing is stored or sent to draw it. Deviations: the band is the workspace's accent with its tile (ADR-016,
// as the shared pack's header), and the two choice marks beside each person are left out, as here they would look
// clickable and record nothing. AIV-P1-551: with a brand colour stored, the band is that colour (BrandScope, ADR-016
// point 8), as on the client's report.

// A date stays on one line (AIV-P1-389).
const nowrap = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;

export function ClientGlance({
  workspace,
  client,
  job,
  answerBy,
  members,
  branding,
}: {
  workspace: string;
  client: string | null;
  job: string;
  answerBy: string;
  members: ShortlistMember[];
  branding: BrandingView;
}) {
  const t = useTranslations('decisionPack.send');
  const tr = useTranslations();
  // AIV-P1-551: the agency's own colour heads the glance as it heads the client's report.
  const branded = Boolean(branding.brandColor && branding.onBrand);
  return (
    <Card tone="raised" flush>
      <BrandScope color={branding.brandColor} onColor={branding.onBrand}>
        <BrandStrip accent={branding.accent} brand={branded}>
          <div className="flex items-center gap-2.5 px-4.5 py-4">
            <span className={branded ? undefined : 'rounded-control ring-2 ring-on-accent'}>
              <BrandTile
                size="sm"
                label={tr('branding.logo.alt', { name: workspace })}
                initials={initials(workspace)}
                logoSrc={branding.logoSrc}
                accent={branding.accent}
                brand={branded && 'inverse'}
              />
            </span>
            <span className="flex flex-col">
              <span className="text-body font-bold">{workspace}</span>
              {client && <span className="text-meta">{t('shortlistFor', { client })}</span>}
            </span>
          </div>
        </BrandStrip>
      </BrandScope>
      <div className="flex flex-col gap-1 px-4.5 py-4">
        <p className="font-display text-section font-bold text-text">{t('yourShortlist', { job })}</p>
        <p className="text-meta text-text-2">
          {t.rich('tapEach', {
            date: new Date(`${answerBy}T12:00:00Z`),
            nw: nowrap,
          })}
        </p>
        <ul className="mt-2 flex flex-col">
          {members.map((m) => (
            <li key={m.candidateId} className="flex items-center gap-2.5 border-t border-border py-2.5">
              {/* One notation, "68 of 100" (AIV-P1-328), not a percentage in a ring. */}
              <span className="shrink-0 font-mono text-meta font-bold text-text tabular-nums">
                {tr('score.ofHundred', { score: m.match })}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-meta font-bold text-text">{m.name ?? tr('ranking.unnamed')}</span>
                <span className="text-meta text-text-2">
                  {m.verified === null ? t('verifiedNone') : t('verified', { percent: m.verified })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
