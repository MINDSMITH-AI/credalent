import { useTranslations } from '@credalent/i18n/react';
import { Button, Menu } from '@credalent/ui';
import { FileText, LogOut } from 'lucide-react';
import Link from 'next/link';
import { startTransition } from 'react';
import { myApplicationsLink } from '../domain/links.ts';

export type AccountMenuProps = {
  /** Ends only the candidate session and lands on the candidate sign-in page. */
  signOutAction: () => Promise<void>;
};

/** The signed-in candidate's account menu: My applications and Sign out, over the page at every width (AIV-P1-672). */
export function AccountMenu({ signOutAction }: AccountMenuProps) {
  const t = useTranslations('candidate.shell');
  return (
    <div className="self-start lg:self-auto">
      <Menu
        trigger={
          <Button type="button" variant="secondary">
            {t('account')}
          </Button>
        }
        items={[
          {
            id: 'applications',
            label: t('myApplications'),
            icon: <FileText className="size-4" />,
            link: <Link href={myApplicationsLink.href} />,
          },
          {
            id: 'sign-out',
            label: t('signOut'),
            icon: <LogOut className="size-4" />,
            onSelect: () => startTransition(signOutAction),
          },
        ]}
      />
    </div>
  );
}
