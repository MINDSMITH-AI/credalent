import { useTranslations } from '@credalent/i18n/react';
import { Button, Card } from '@credalent/ui';
import { FileText, LogOut } from 'lucide-react';
import Link from 'next/link';
import type { RefObject } from 'react';
import { myApplicationsLink } from '../domain/links.ts';

export type AccountMenuProps = {
  /** State and handlers from the shell controller. */
  menu: {
    open: boolean;
    id: string;
    root: RefObject<HTMLDivElement | null>;
    button: RefObject<HTMLButtonElement | null>;
    toggle: () => void;
    close: () => void;
  };
  /** Ends only the candidate session and lands on the candidate sign-in page. */
  signOutAction: () => Promise<void>;
};

const item =
  'flex min-h-11 w-full items-center gap-2 rounded-control px-3 text-start font-normal text-text hover:bg-surface-subtle ' +
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus';

/**
 * The signed-in candidate's account menu: My applications and Sign out, each with an icon, over the page at every
 * width so the header never grows (AIV-P1-672).
 */
// shortcut: hand-rolled, not the shared Menu: Radix's menu put the public pages over their script budget (web-vitals,
// /jobs). Move it onto Menu once lighthouserc.cjs's budget is cut.
export function AccountMenu({ menu: { open, id, root, button, toggle, close }, signOutAction }: AccountMenuProps) {
  const t = useTranslations('candidate.shell');
  return (
    <div ref={root} className="relative self-start lg:self-auto">
      <Button
        ref={button}
        type="button"
        variant="secondary"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        {t('account')}
      </Button>
      {open && (
        <Card
          id={id}
          tone="menu"
          className="absolute end-0 top-full z-20 mt-1 min-w-52 max-lg:start-0 max-lg:end-auto"
          contentClassName="flex flex-col"
        >
          <Link href={myApplicationsLink.href} className={item} onClick={close}>
            <FileText aria-hidden="true" className="size-4 shrink-0" />
            {t('myApplications')}
          </Link>
          <form action={signOutAction}>
            <button type="submit" className={item}>
              <LogOut aria-hidden="true" className="size-4 shrink-0" />
              {t('signOut')}
            </button>
          </form>
        </Card>
      )}
    </div>
  );
}
