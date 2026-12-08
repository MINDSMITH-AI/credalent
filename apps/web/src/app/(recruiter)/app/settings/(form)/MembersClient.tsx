'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { ReactNode } from 'react';
import { Button, Dialog } from '@credalent/ui';
import { InviteForm } from '@/features/members/components/InviteForm.tsx';
import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { RoleGuide } from '@/features/members/components/RoleGuide.tsx';
import type { MemberRow, Option } from '@/features/members/domain/members.ts';
import { useCopyLink } from '@/features/members/hooks/useCopyLink.ts';
import { useInviteController } from '@/features/members/hooks/useInviteController.ts';
import { useMembersController } from '@/features/members/hooks/useMembersController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { SignInTimings } from '@/features/settings/components/SignInTimings.tsx';
import { YourSessions } from '@/features/settings/components/YourSessions.tsx';
import { signOutEverywhere } from '@/features/settings/services/signOutEverywhere.ts';
import { SIGN_IN_KEYS, type WorkspaceSettings } from '@/features/settings/domain/settings.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';

type MembersData = { rows: MemberRow[]; jobs: Option[]; clients: Option[] | null };
type Props = { members: MembersData | null; settings: WorkspaceSettings; canEdit: boolean; outbound: boolean };

/**
 * Members and roles (AIV-P1-003, AIV-P1-108): an admin's members table with "Invite member" and Edit; then "What each
 * role can do", the folded invitation and sign-in timings, and "Sign out everywhere" (AIV-P1-398). Only an admin lists members (`member.invite`), so anyone
 * else sees the role guide and the timings, read-only.
 */
export function MembersClient({ members, settings, canEdit, outbound }: Props) {
  const t = useTranslations('members');
  const timings = useSettingsController(settings, SIGN_IN_KEYS);
  const after = (
    <>
      <RoleGuide />
      <SignInTimings view={timings} canEdit={canEdit} />
      <YourSessions onSignOutEverywhere={signOutEverywhere} />
    </>
  );
  if (!members)
    return <SettingsSection id="members" title={t('section.title')} lead={t('section.lead')} after={after} />;
  return <ManageMembers {...members} outbound={outbound} after={after} />;
}

function ManageMembers({
  rows,
  jobs,
  clients,
  outbound,
  after,
}: MembersData & { outbound: boolean; after: ReactNode }) {
  const t = useTranslations('members');
  const invite = useInviteController();
  const manage = useMembersController();
  const panel = useCopyLink();
  const invited = invite.state.invited;
  return (
    <SettingsSection
      id="members"
      title={t('section.title')}
      lead={t('section.count', { count: rows.length })}
      after={after}
      action={
        <Dialog
          trigger={<Button variant="primary">{t('invite.title')}</Button>}
          title={t('invite.title')}
          closeLabel={t('actions.close')}
        >
          {/* Outbound email off (OUTBOUND, AIV-P1-165): the form makes a link the admin sends themselves (AIV-P1-205). */}
          <div className="pb-4">
            <InviteForm
              jobs={jobs}
              clients={clients}
              {...invite}
              outbound={outbound}
              link={
                invited?.path ? panel({ email: invited.email, expiresAt: invited.expiresAt, path: invited.path }) : null
              }
            />
          </div>
        </Dialog>
      }
    >
      <MembersTable
        rows={rows}
        jobs={jobs}
        clients={clients}
        {...manage}
        link={manage.state.link && panel(manage.state.link)}
      />
    </SettingsSection>
  );
}
