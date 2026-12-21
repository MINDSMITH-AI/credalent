'use client';

// Deviations AIV-P2-111/112/116: CandidateNew has no account proof or structured references. Both sit under the cited work.
// AIV-P1-708: Candidate.dc.html draws no GitHub account card at all, so the whole card is a deviation: it sits under the cited work
// and says what was read and what authorship is still unproven (a functional need, AGENTS.md 1.6).
import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, ValueBasis } from '@credalent/ui';
import Link from 'next/link';
import type { Route } from 'next';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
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
  read,
  name,
  onRequest,
}: {
  checks: NonNullable<ProfileData['githubChecks']>;
  /** The repositories actually read for this job (not the flagged subset in `checks`). */
  read: readonly string[];
  name?: string | null | undefined;
  onRequest: (() => void) | null | undefined;
}) {
  const t = useTranslations('githubProof');
  const tRanking = useTranslations('ranking');
  const firstName = firstNameOf(name ?? null);
  const unproven = checks.some((c) => c.loginCapped);
  const proven = checks.find((c) => c.provenAt);
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      {read.length > 0 && (
        <p className="text-body wrap-anywhere">
          {t('read', { count: read.length, names: read.join(', ') })}{' '}
          <ValueBasis basis="observed" label={tRanking('observed')} />
        </p>
      )}
      {proven?.provenAt && <p className="text-body">{t('proven', { at: proven.provenAt })}</p>}
      {checks.some((c) => c.proofDiffers) && <p className="text-body">{t('differs')}</p>}
      {unproven && (
        <p className="text-body">
          {t('unproven')} <ValueBasis basis="not-available" label={t('creditedBasis')} />
        </p>
      )}
      {onRequest && unproven && (
        <Button onClick={onRequest}>{firstName ? t('ask', { firstName }) : t('askUnnamed')}</Button>
      )}
    </Card>
  );
}
