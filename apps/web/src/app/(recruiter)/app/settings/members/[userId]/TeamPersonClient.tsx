'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { PauseAccess, PersonLine, PersonState, TeamPerson } from '@/features/members/components/TeamPerson.tsx';
import type { PersonFacts } from '@/features/members/domain/person.ts';
import { usePersonController } from '@/features/members/hooks/usePersonController.ts';

/** A person's page: its header with the pause and, under it, role, jobs, sessions, last entries and removal (AIV-P2-212). */
export function TeamPersonClient({ person }: { person: PersonFacts }) {
  const t = useTranslations('members');
  const tn = useTranslations('shell.nav');
  // An identity row that is gone leaves no name: the page still says whose place it is.
  const view = usePersonController(person.label ? person : { ...person, label: t('unknownMember') });
  const name = person.name ?? t('unknownMember');
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('team.breadcrumb')}
            items={[
              <Link key="team" href="/app/settings/members">
                {tn('team')}
              </Link>,
              name,
            ]}
          />
        }
        title={person.self ? t('team.you', { name }) : name}
        description={<PersonLine person={person} />}
        actions={
          <>
            <PersonState status={person.status} />
            <PauseAccess view={view} />
          </>
        }
      />
      <TeamPerson view={view} />
    </>
  );
}
