import { ArrowUpRight, Bell } from 'lucide-react';
import { column, navLink } from '@/features/marketing-home/domain/layout.ts';
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Logo, PublicFooter, PublicHeader, PageContainer } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { policyLinks } from '@/features/marketing-home/domain/links.ts';
import {
  accountLink,
  footerLinks,
  headerLinks,
  isCurrent,
  myApplicationsLink,
  notificationsHref,
  signInLink,
} from '../domain/links.ts';
import { AccountMenu, type AccountMenuProps } from './AccountMenu.tsx';

// Deviation from the artboards: no Plans or Portfolio links until those pages exist (AIV-P1-095).
// Deviation from the artboards: signed in, My applications is a text link and an Account menu holds My applications and
// Sign out (AIV-P1-335); signed out shows Jobs, a "Sign in" link (AIV-P1-348 A-03) and a Create account button.
// Deviation from the artboards: the footer no longer carries the pay rule; it moved to the Plus band on the home page and
// the sign-up card, where it sits next to the offer it qualifies. The header and footer are the shared PublicHeader and
// PublicFooter (AIV-P1-334), with the footer's theme switch passed in as `themeControl` (AIV-P1-355).
export type CandidateShellProps = {
  signedIn: boolean;
  pathname: string;
  /** Ends only the candidate session and lands on the candidate sign-in page. */
  signOutAction: () => Promise<void>;
  /** State of the signed-in account menu (from the controller). */
  accountMenu: AccountMenuProps['menu'];
  /**
   * The copyright line, worded on the server: the same in both renders, and formatting a first message in the browser
   * loads its locale data, a third of this shell's hydration time (AIV-P5-006).
   */
  copyright: string;
  /** The footer's theme switch (a server-rendered element, as it reads the theme cookie). */
  themeControl: ReactNode;
  /** The signed-in candidate's open "Needs you" rows; null when they could not be read. */
  needsYou?: number | null;
  children: ReactNode;
};

// AIV-P1-531: a full-width candidate hero and a shared reading column on the other public routes.
export function CandidateShell({
  signedIn,
  pathname,
  signOutAction,
  accountMenu,
  copyright,
  themeControl,
  needsYou,
  children,
}: CandidateShellProps) {
  const t = useTranslations('candidate.shell');
  const footer = useTranslations('publicShell.footer');
  const home = pathname === '/candidates';
  const container = home ? column : 'mx-auto w-full max-w-page px-4 md:px-6';
  const current = (href: string) => (isCurrent(pathname, href) ? 'page' : undefined);
  const links = signedIn ? [...headerLinks, myApplicationsLink] : headerLinks;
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
            <Logo wordmark={t('wordmark')} {...(home ? {} : { suffix: t('audience') })} />
          </Link>
        }
        menuLabel={t('nav.menu')}
        navLabel={t('nav.label')}
        navClassName="lg:flex-1 lg:gap-5"
      >
        <ul className="flex flex-col lg:mx-auto lg:flex-row lg:flex-wrap lg:gap-x-5">
          {links.map(({ key, href }) => (
            <li key={key}>
              <Link href={href} aria-current={current(href)} className={navLink}>
                {t(home && key === 'jobs' ? 'nav.browse' : `nav.${key}`)}
              </Link>
            </li>
          ))}
          {home && (
            <>
              <li>
                <a className={navLink} href="#your-application">
                  {t('nav.how')}
                </a>
              </li>
              <li>
                <a className={navLink} href="#candidate-faq">
                  {t('nav.faq')}
                </a>
              </li>
              <li>
                <Link className={navLink} href="/">
                  {t('footer.forRecruiters')}
                  <ArrowUpRight aria-hidden size={16} className="rtl:-scale-x-100" />
                </Link>
              </li>
            </>
          )}
        </ul>
        {!signedIn && (
          <Link href={signInLink.href} className={`${navLink} self-start lg:self-auto`}>
            {t(signInLink.key)}
          </Link>
        )}
        {signedIn && (
          <Link
            href={notificationsHref}
            aria-label={needsYou ? t('notificationsNew', { count: needsYou }) : t('notifications')}
            aria-current={current(notificationsHref)}
            className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-2 self-start rounded-control text-text hover:bg-surface-subtle aria-[current=page]:bg-brand-subtle aria-[current=page]:text-brand-text lg:self-auto"
          >
            <Bell aria-hidden size={20} />
            {/* In the phone menu the bell has its word, as the other entries do. */}
            <span className="text-label lg:hidden">{t('notifications')}</span>
            {!!needsYou && (
              <span
                aria-hidden
                className="min-w-4.5 rounded-full bg-err-text px-1 text-center text-meta leading-4.5 font-bold text-surface lg:absolute lg:end-0.5 lg:top-0.5"
              >
                {needsYou}
              </span>
            )}
          </Link>
        )}
        {/* Secondary, not primary: the page below owns the one primary action (DESIGN.md). */}
        {signedIn ? (
          <AccountMenu menu={accountMenu} signOutAction={signOutAction} />
        ) : (
          <Link
            href={accountLink.href}
            aria-current={current(accountLink.href)}
            className={`${buttonClassName('secondary')} self-start lg:self-auto`}
          >
            {t(accountLink.key)}
          </Link>
        )}
      </PublicHeader>
      {home ? (
        <main id="content" tabIndex={-1} className="flex-1">
          {children}
        </main>
      ) : (
        <PageContainer as="main" id="content" tabIndex={-1} className="flex-1">
          {children}
        </PageContainer>
      )}
      <PublicFooter
        wordmark={t('wordmark')}
        columnClassName={container}
        navLabel={footer('label')}
        links={[
          ...footerLinks.map(({ key, href }) => ({ label: t(`footer.${key}`), href })),
          ...policyLinks.map(({ key, href }) => ({ label: footer(key), href })),
        ]}
        copyright={copyright}
        residency={footer('residency')}
        themeControl={themeControl}
      />
    </div>
  );
}
