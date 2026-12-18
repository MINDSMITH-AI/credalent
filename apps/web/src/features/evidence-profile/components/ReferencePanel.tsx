'use client';

// Deviations AIV-P2-111/112/116: CandidateNew has no account proof or structured references. Both sit under the cited work.
import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card } from '@credalent/ui';
import Link from 'next/link';
import type { Route } from 'next';
import type { ProfileData } from '../domain/profile.ts';

export function ReferencePanel({ view }: { view: Pick<ProfileData, 'referenceHref' | 'references'> }) {
  const t = useTranslations('references');
  return (
    <Card as="section" level={2} id="references" title={t('title')} contentClassName="flex flex-col items-start gap-5">
      {view.references?.map((r) => (
        <div key={r.sourceId} className="flex flex-col gap-2">
          <p className="text-body font-bold">
            {t('summary', {
              date: new Date(r.calledOn),
              role: t(`roles.${r.calledRole}`),
              relativeLevel: t(`relativeLevels.${r.relativeLevel}`).toLowerCase(),
              from: new Date(r.overlapFrom + '-01'),
              to: new Date(r.overlapTo + '-01'),
              origin: t(`origins.${r.origin}`),
            })}
          </p>
          <ul className="flex flex-col gap-2 text-body text-text-2">
            {r.claims.map((c) => (
              <li key={c.itemId} className="wrap-anywhere">
                {t('claimAnswer', { answer: t(`answers.${c.answer}`), excerpt: c.excerpt })}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {view.referenceHref && (
        <Link className={buttonClassName()} href={view.referenceHref as Route}>
          {t('record')}
        </Link>
      )}
    </Card>
  );
}

export function GitHubChecks({
  checks,
  onRequest,
}: {
  checks: NonNullable<ProfileData['githubChecks']>;
  onRequest: (() => void) | null | undefined;
}) {
  const t = useTranslations('githubProof');
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      {checks.map((c) => (
        <div key={c.sourceId} className="text-body wrap-anywhere">
          <strong>{c.repository}</strong>
          {c.provenAt && <p>{t('proven', { at: c.provenAt })}</p>}
          {c.proofDiffers && <p>{t('differs')}</p>}
          {c.loginCapped && <p>{t('gap')}</p>}
        </div>
      ))}
      {onRequest && checks.some((c) => c.loginCapped) && (
        <Button onClick={onRequest} aria-label={t('requestLabel')}>
          {t('request')}
        </Button>
      )}
    </Card>
  );
}
