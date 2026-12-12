'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Agent, buttonClassName, Card, Empty, Kpi } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import type { PoolPerson } from '../domain/pool.ts';

// AIV-P1-516: Talent pool, ported from R-Pool (docs/01-design/artboards/R-Pool.dc.html). The artboard draws data
// Credalent does not hold; none of it is invented. Deviations:
// - "Fit this job" and "Evidence reused" are "Not yet available" (AGENTS.md 1.7): nothing matches a pool to a job or
//   counts reused evidence yet;
// - each card shows the name, the job the person came from and "Profile", not the artboard's score ring ("Re-scored
//   against Senior Data Engineer"), its reason line ("Silver medallist", "open to offers") or "Invite": a pool person is
//   not re-scored for a new job, and nothing here invites anyone (AGENTS.md 1.5);
// - no "Match to a job" button and no avatar initials: not built, and @credalent/ui has no avatar;
// - the Agent strip's question asks Ask Credalent and is drawn only when the member may ask (`onAsk`); no MCP tool name is drawn until the
//   tool it names is confirmed;
// - the people are not ranked: the pool is listed in the order the jobs list them.

export function Pool({ people, onAsk }: { people: PoolPerson[]; onAsk?: ((question: string) => void) | undefined }) {
  const t = useTranslations('pool');
  const question = t('agent.fit');
  return (
    <div className="flex flex-col gap-6">
      {onAsk && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[{ id: 'fit', label: question }]}
          onSelect={() => onAsk(question)}
        />
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Kpi
          label={t('kpi.inPool')}
          value={String(people.length)}
          basis="observed"
          basisLabel={t('basis.observed')}
          notAvailableLabel={t('basis.notAvailable')}
          detail={t('kpi.inPoolDetail')}
        />
        <Kpi
          label={t('kpi.fit')}
          value={null}
          basis="observed"
          basisLabel={t('basis.observed')}
          notAvailableLabel={t('basis.notAvailable')}
          detail={t('kpi.fitDetail')}
        />
        <Kpi
          label={t('kpi.reused')}
          value={null}
          basis="observed"
          basisLabel={t('basis.observed')}
          notAvailableLabel={t('basis.notAvailable')}
          detail={t('kpi.reusedDetail')}
        />
      </div>
      {people.length === 0 ? (
        <Card>
          <Empty title={t('empty.title')}>{t('empty.body')}</Empty>
        </Card>
      ) : (
        <ul aria-label={t('listLabel')} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {people.map((person) => (
            <Card as="li" key={person.personId} contentClassName="flex flex-col gap-3">
              <h3 className="text-card text-text">{person.name ?? t('unnamed')}</h3>
              <p className="text-meta text-text-3">{t('from', { job: person.jobTitle })}</p>
              {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
              <Link
                href={profileHref(person.personId, person.jobId) as Route}
                aria-label={t('profileFor', { name: person.name ?? t('unnamed') })}
                className={buttonClassName('secondary', 'compact')}
              >
                {t('profile')}
              </Link>
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}
