'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { ReactNode } from 'react';
import { Button, Dialog } from '@credalent/ui';
import { HandOverCard } from '@/features/members/components/HandOverCard.tsx';
import { InviteForm } from '@/features/members/components/InviteForm.tsx';
import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { PlacesLine } from '@/features/members/components/PlacesLine.tsx';
import { RoleGuide } from '@/features/members/components/RoleGuide.tsx';
import type { HandOverCard as HandOverData, MemberRow, Option, Places } from '@/features/members/domain/members.ts';
import { useCopyLink } from '@/features/members/hooks/useCopyLink.ts';
import { useHandOverController } from '@/features/members/hooks/useHandOverController.ts';
import { useInviteController } from '@/features/members/hooks/useInviteController.ts';
import { useMembersController } from '@/features/members/hooks/useMembersController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { SignInTimings } from '@/features/settings/components/SignInTimings.tsx';
import { INVITE_BUTTON_ID, SIGN_IN_KEYS, type WorkspaceSettings } from '@/features/settings/domain/settings.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';

type MembersData = { rows: MemberRow[]; jobs: Option[]; clients: Option[] | null };
type Props = {
  members: MembersData | null;
  settings: WorkspaceSettings;
  canEdit: boolean;
  outbound: boolean;
  /** Places used and the plan's limit (AIV-P2-207); null where nothing is limited, or for anyone who lists no members. */
  places?: Places | null;
  /** "Hand over the workspace" for the owner and admins (AIV-P2-206); null for anyone else. */
  handOver?: HandOverData | null;
};

/**
 * Members and roles (AIV-P1-003, AIV-P1-108): an admin's members table with "Invite member" and Edit; then "What each
 * role can do" and the folded invitation and sign-in timings. Only an admin lists members (`member.invite`), so anyone
 * else sees the role guide and the timings, read-only. The places line sits above the table and "Hand over the
 * workspace" under the role guide (AIV-P2-206, AIV-P2-207), until the team pages of AIV-P2-208 take them. "Invite member"
 * is never locked at the limit: hiring owners and interviewers are free, and the form and the server refuse a paying role.
 */
export function MembersClient({ members, settings, canEdit, outbound, places = null, handOver = null }: Props) {
  const t = useTranslations('members');
  const timings = useSettingsController(settings, SIGN_IN_KEYS);
  const after = (
    <>
      <RoleGuide />
      {handOver && <HandOver card={handOver} />}
      <SignInTimings view={timings} canEdit={canEdit} />
    </>
  );
  if (!members) return <SettingsSection id="members" title={t('section.title')} after={after} />;
  return <ManageMembers {...members} outbound={outbound} after={after} places={places} />;
}

function HandOver({ card }: { card: HandOverData }) {
  return <HandOverCard {...useHandOverController(card)} />;
}

function ManageMembers({
  rows,
  jobs,
  clients,
  outbound,
  after,
  places,
}: MembersData & { outbound: boolean; after: ReactNode; places: Places | null }) {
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
          trigger={
            <Button id={INVITE_BUTTON_ID} variant="secondary">
              {t('invite.title')}
            </Button>
          }
          title={t('invite.title')}
          closeLabel={t('actions.close')}
        >
          {/* Outbound email off (OUTBOUND, AIV-P1-165): the form makes a link the admin sends themselves (AIV-P1-205). */}
          <InviteForm
            jobs={jobs}
            clients={clients}
            {...invite}
            outbound={outbound}
            places={places}
            link={
              invited?.path ? panel({ email: invited.email, expiresAt: invited.expiresAt, path: invited.path }) : null
            }
          />
        </Dialog>
      }
    >
      {places && <PlacesLine places={places} />}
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
