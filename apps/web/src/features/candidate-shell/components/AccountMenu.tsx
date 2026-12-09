import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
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
  'flex min-h-11 w-full items-center rounded-control px-3 text-start font-medium text-text hover:bg-surface-subtle ' +
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus';

/** The signed-in candidate's account menu: My applications and Sign out. */
export function AccountMenu({ menu: { open, id, root, button, toggle, close }, signOutAction }: AccountMenuProps) {
  const t = useTranslations('candidate.shell');
  return (
    <div ref={root} className="relative self-start md:self-auto">
      <Button
        ref={button}
        type="button"
        variant="secondary"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="true"
        onClick={toggle}
      >
        {t('account')}
      </Button>
      {open && (
        <div
          id={id}
          className="z-20 mt-1 flex min-w-52 flex-col rounded-card border border-border bg-surface p-1 shadow-pop md:absolute md:end-0 md:top-full"
        >
          <Link href={myApplicationsLink.href} className={item} onClick={close}>
            {t('myApplications')}
          </Link>
          <form action={signOutAction}>
            <button type="submit" className={item}>
              {t('signOut')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
