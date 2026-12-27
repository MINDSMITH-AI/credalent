'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { SignInTimings } from '@/features/settings/components/SignInTimings.tsx';
import { SIGN_IN_KEYS, type WorkspaceSettings } from '@/features/settings/domain/settings.ts';
import { useSettingsController } from '@/features/settings/hooks/useSettingsController.ts';

type Props = {
  settings: WorkspaceSettings;
  canEdit: boolean;
  /** The owner and admins (`member.invite`): the link to "Team". */
  team: boolean;
  /** The owner, admins and recruiters (`team.roles`): the link to "What each role can do". */
  roles: boolean;
};

/**
 * Members and roles in Settings (AIV-P1-108). The people, their invitations, the places and the hand-over moved to the
 * team pages (AIV-P2-208): this section links to them, and keeps the folded invitation and sign-in timings.
 */
export function MembersClient({ settings, canEdit, team, roles }: Props) {
  const t = useTranslations();
  const timings = useSettingsController(settings, SIGN_IN_KEYS);
  return (
    <SettingsSection
      id="members"
      title={t('members.section.title')}
      lead={t(team ? 'members.section.lead' : 'members.section.leadRoles')}
      after={<SignInTimings view={timings} canEdit={canEdit} />}
    >
      <div className="flex flex-wrap gap-3 pt-3">
        {team && (
          <Link href="/app/settings/members" className={buttonClassName('secondary')}>
            {t('shell.nav.team')}
          </Link>
        )}
        {roles && (
          <Link href="/app/settings/members/roles" className={buttonClassName('secondary')}>
            {t('members.rolesPage.link')}
          </Link>
        )}
      </div>
    </SettingsSection>
  );
}
