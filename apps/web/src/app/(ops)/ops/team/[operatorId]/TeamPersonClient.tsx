'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { PersonLine, PersonState, TeamPerson } from '@/features/ops/components/TeamPerson.tsx';
import type { TeamPersonFacts } from '@/features/ops/domain/teamPerson.ts';
import { useTeamPersonController } from '@/features/ops/hooks/useTeamPersonController.ts';

/** A person's page: the header's state and "Pause access" and the page below share one controller (AIV-P2-203). */
export function TeamPersonClient({ person }: { person: TeamPersonFacts }) {
  const t = useTranslations('ops.team');
  const view = useTeamPersonController(person);
  const name = person.name ?? person.email;
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb')}
            items={[
              <Link key="team" href="/ops/team">
                {t('title')}
              </Link>,
              name,
            ]}
          />
        }
        title={person.you ? t('you', { name }) : name}
        description={<PersonLine person={person} />}
        actions={<PersonState view={view} />}
      />
      <TeamPerson view={view} emails={person.emails} />
    </>
  );
}
