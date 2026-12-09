import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Logo, PublicFooter, PublicHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { policyLinks } from '@/features/marketing-home/domain/links.ts';
import { accountLink, footerLinks, headerLinks, isCurrent, myApplicationsLink, signInLink } from '../domain/links.ts';

// Deviation from the artboards: a "Sign in" link before "Create free account" when signed out (AIV-P1-348 A-03), which
// the artboards do not draw. Deviation from the artboards: no Free CV check, Plans or Portfolio links until those pages exist (AIV-P1-095).
// Deviation from the artboards: the footer no longer carries the pay rule; it moved to the Plus band on the home page and
// the sign-up card, where it sits next to the offer it qualifies. The header and footer are the shared PublicHeader and
// PublicFooter (AIV-P1-334), with the footer's theme switch passed in as `themeControl` (AIV-P1-355).
export type CandidateShellProps = {
  signedIn: boolean;
  pathname: string;
  /** Ends only the candidate session and lands on the candidate sign-in page. */
  signOutAction: () => Promise<void>;
  /** The copyright year, read on the server so it does not differ between server and browser render. */
  year: number;
  /** The footer's theme switch (a server-rendered element, as it reads the theme cookie). */
  themeControl: ReactNode;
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

export function CandidateShell({
  signedIn,
  pathname,
  signOutAction,
  year,
  themeControl,
  children,
}: CandidateShellProps) {
  const t = useTranslations('candidate.shell');
  const footer = useTranslations('publicShell.footer');
  const account = signedIn ? myApplicationsLink : accountLink;
  const current = (href: string) => (isCurrent(pathname, href) ? 'page' : undefined);
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader
        columnClassName={container}
        logo={
          <Link
            href="/candidates"
            aria-label={t('siteTitle')}
            className="inline-flex min-h-11 items-center rounded-control"
          >
            <Logo wordmark={t('wordmark')} suffix={t('audience')} />
          </Link>
        }
        menuLabel={t('nav.menu')}
        navLabel={t('nav.label')}
        navClassName="md:flex-1"
      >
        <ul className="flex flex-col md:mx-auto md:flex-row md:flex-wrap md:gap-x-4">
          {headerLinks.map(({ key, href }) => (
            <li key={key}>
              <Link href={href} aria-current={current(href)} className={navLink}>
                {t(`nav.${key}`)}
              </Link>
            </li>
          ))}
        </ul>
        {!signedIn && (
          <Link href={signInLink.href} className={`${navLink} self-start md:self-auto`}>
            {t(signInLink.key)}
          </Link>
        )}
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
      </PublicHeader>
      <main id="content" tabIndex={-1} className={`${container} flex-1 pt-[clamp(24px,4vw,48px)] pb-16`}>
        {children}
      </main>
      <PublicFooter
        columnClassName={container}
        navLabel={footer('label')}
        links={[
          ...footerLinks.map(({ key, href }) => ({ label: t(`footer.${key}`), href })),
          ...policyLinks.map(({ key, href }) => ({ label: footer(key), href })),
        ]}
        copyright={footer('copyright', { year })}
        residency={footer('residency')}
        themeControl={themeControl}
      />
    </div>
  );
}
