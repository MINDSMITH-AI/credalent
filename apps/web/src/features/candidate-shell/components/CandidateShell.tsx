import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, NavMenu } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { accountLink, footerLinks, headerLinks, isCurrent, myApplicationsLink } from '../domain/links.ts';

// Deviation from the artboards: no Free CV check, Plans or Portfolio links until those pages exist (AIV-P1-095).
// Deviation from the artboards: the footer no longer carries the pay rule; it moved to the Plus band on the home page and
// the sign-up card, where it sits next to the offer it qualifies.
export type CandidateShellProps = {
  signedIn: boolean;
  pathname: string;
  /** Ends only the candidate session and lands on the candidate sign-in page. */
  signOutAction: () => Promise<void>;
  children: ReactNode;
};

// The artboard's .wlink: an ink underline draws in from the start edge on hover and stays under the current page, which
// is also set in weight, so it never rests on colour alone.
const navLink =
  'inline-flex min-h-11 items-center px-1.5 font-medium text-text-2 hover:text-text ' +
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-position-[6px_calc(100%-10px)] rtl:bg-position-[calc(100%-6px)_calc(100%-10px)] bg-size-[0_1.5px] ' +
  'transition-[background-size,color] duration-120 ease-case hover:bg-size-[calc(100%-12px)_1.5px] motion-reduce:transition-none ' +
  'aria-[current=page]:font-semibold aria-[current=page]:text-text aria-[current=page]:bg-size-[calc(100%-12px)_1.5px]';

// The artboard's 1120 px column with fluid gutters.
const container = 'mx-auto w-full max-w-280 px-[clamp(20px,4vw,40px)]';

export function CandidateShell({ signedIn, pathname, signOutAction, children }: CandidateShellProps) {
  const t = useTranslations('candidate.shell');
  const account = signedIn ? myApplicationsLink : accountLink;
  const current = (href: string) => (isCurrent(pathname, href) ? 'page' : undefined);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border bg-surface">
        <div className={`${container} flex flex-wrap items-center gap-x-6 gap-y-2 py-3`}>
          <Link href="/candidates" className="flex min-h-11 items-center gap-2.5 rounded-control">
            <span className="font-display text-[20px] font-bold tracking-tight text-text">{t('wordmark')}</span>{' '}
            <span className="border-s border-border-strong ps-2.5 text-meta text-text-2">{t('audience')}</span>
          </Link>
          <NavMenu menuLabel={t('nav.menu')} navLabel={t('nav.label')} className="md:flex-1">
            <ul className="flex flex-col md:mx-auto md:flex-row md:flex-wrap md:gap-x-4">
              {headerLinks.map(({ key, href }) => (
                <li key={key}>
                  <Link href={href} aria-current={current(href)} className={navLink}>
                    {t(`nav.${key}`)}
                  </Link>
                </li>
              ))}
            </ul>
            {/* Secondary, not primary: the page below owns the one primary action (DESIGN.md). */}
            <Link
              href={account.href as Route}
              aria-current={current(account.href)}
              className={`${buttonClassName('secondary')} self-start md:self-auto`}
            >
              {t(account.key)}
            </Link>
            {signedIn && (
              <form action={signOutAction} className="self-start md:self-auto">
                <Button type="submit" variant="ghost">
                  {t('signOut')}
                </Button>
              </form>
            )}
          </NavMenu>
        </div>
      </header>
      <main id="content" tabIndex={-1} className={`${container} flex-1 pt-[clamp(24px,4vw,48px)] pb-16`}>
        {children}
      </main>
      <footer className="border-t border-border">
        <div className={`${container} flex flex-col gap-3 py-6 md:flex-row md:items-center md:justify-between`}>
          <p className="text-meta text-text-2">{t('footer.rule')}</p>
          <nav aria-label={t('footer.label')}>
            <ul className="-mx-1.5 flex flex-wrap gap-x-4">
              {footerLinks.map(({ key, href }) => (
                <li key={key}>
                  <Link href={href} className={navLink}>
                    {t(`footer.${key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </footer>
    </div>
  );
}
