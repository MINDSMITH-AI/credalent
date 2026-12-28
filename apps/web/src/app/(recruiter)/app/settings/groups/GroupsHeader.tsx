'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** The header of Groups and of its loading and failed states. A leader has no team list, so it is not a link for them. */
export function GroupsHeader({ manages = false, actions }: { manages?: boolean; actions?: ReactNode }) {
  const t = useTranslations();
  return (
    <PageHeader
      breadcrumb={
        <Breadcrumb
          label={t('members.team.breadcrumb')}
          items={[
            <Link key="settings" href="/app/settings">
              {t('shell.nav.settings')}
            </Link>,
            ...(manages
              ? [
                  <Link key="team" href="/app/settings/members">
                    {t('shell.nav.team')}
                  </Link>,
                ]
              : []),
            t('members.groups.title'),
          ]}
        />
      }
      title={t('members.groups.title')}
      description={t('members.groups.subtitle')}
      actions={actions}
    />
  );
}
