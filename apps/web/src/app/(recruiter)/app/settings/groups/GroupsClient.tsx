'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
import { Plus } from 'lucide-react';
import { Groups } from '@/features/members/components/Groups.tsx';
import { TeamTabs } from '@/features/members/components/TeamTabs.tsx';
import type { GroupsData } from '@/features/members/domain/groups.ts';
import { useGroupsController } from '@/features/members/hooks/useGroupsController.ts';
import { GroupsHeader } from './GroupsHeader.tsx';

/** The groups page (AIV-P2-216): its header with "New group" for the owner and admins, the tabs and the groups. */
export function GroupsClient({ data }: { data: GroupsData }) {
  const t = useTranslations('members.groups');
  const view = useGroupsController(data);
  return (
    <>
      <GroupsHeader
        manages={data.manages}
        // One primary button a view: with no group the empty state has it, and an open form has its own.
        actions={
          data.manages &&
          data.groups.length > 0 &&
          !view.panel && (
            <Button variant="primary" onClick={() => view.onPanel({ kind: 'new' })}>
              <Plus aria-hidden="true" className="size-4" />
              {t('new')}
            </Button>
          )
        }
      />
      <TeamTabs current="groups" manages={data.manages} />
      <Groups view={view} />
    </>
  );
}
