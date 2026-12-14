// AIV-P1-531: approved portrait, guided tour, family explorer and FAQs replace the static R-Website sections.
// Keep the desk link for signed-in recruiters and hide the candidate site in pilot mode (AIV-P1-493, AIV-P2-094).
import { buttonClassName, Logo, PublicHeader } from '@credalent/ui';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Hero } from './Landing.tsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { column, navLink } from '../domain/layout.ts';
import { links } from '../domain/links.ts';
import { EvidenceCard, type EvidenceCardProps } from './EvidenceCard.tsx';

export type MarketingHomeLabels = {
  wordmark: string;
  homeLabel: string;
  navLabel: string;
  /** The phone header's button that opens the links. */
  menu: string;
  howItWorks: string;
  roles: string;
  trust: string;
  /** The candidate site's nav link; absent while the pilot runs and the site is closed (AIV-P2-094). */
  candidates?: string | undefined;
  signIn: string;
  createWorkspaceShort: string;
  /** "Go to your desk", set when a recruiter is signed in: it replaces Sign in and Create workspace in the header. */
  desk?: string | undefined;
  /** The small tag above the headline: "Evidence-based hiring". */
  eyebrow: string;
  /** The headline, its last words in the brand colour. */
  headline: ReactNode;
  lead: string;
  createWorkspace: string;
  tour: ReactNode;
  reassurance: string;
};

export type MarketingHomeProps = {
  labels: MarketingHomeLabels;
  card: EvidenceCardProps;
  children?: ReactNode;
  /** Rendered after <main>, so it is the page's contentinfo landmark. */
  footer: ReactNode;
};

export function MarketingHome({ labels: l, card, children, footer }: MarketingHomeProps) {
  return (
    <div className="mk-page flex min-h-screen flex-col bg-bg text-text">
      <PublicHeader
        columnClassName={column}
        logo={
          <Link href="/" aria-label={l.homeLabel} className="inline-flex min-h-11 items-center rounded-control">
            <Logo wordmark={l.wordmark} />
          </Link>
        }
        menuLabel={l.menu}
        navLabel={l.navLabel}
        navClassName="lg:gap-x-6"
        actions={
          <div className="flex items-center gap-2">
            {l.desk ? (
              <a className={`${buttonClassName('secondary')} max-lg:hidden`} href={links.product}>
                {l.desk}
              </a>
            ) : (
              <>
                <a className={`${buttonClassName('ghost')} max-lg:hidden`} href={links.signIn}>
                  {l.signIn}
                </a>
                <a className={`${buttonClassName('secondary')} max-lg:hidden`} href={links.signUp}>
                  {l.createWorkspaceShort}
                </a>
              </>
            )}
          </div>
        }
      >
        <a className={navLink} href={links.howItWorks}>
          {l.howItWorks}
        </a>
        <a className={navLink} href={links.roles}>
          {l.roles}
        </a>
        <a className={navLink} href={links.trust}>
          {l.trust}
        </a>
        {l.candidates && (
          <a className={navLink} href={links.candidates}>
            {l.candidates}
            <ArrowUpRight size={16} aria-hidden className="rtl:-scale-x-100" />
          </a>
        )}
        {/* Sign in and Create workspace sit in the opened menu on a phone, so the header row is the logo and Menu. */}
        {l.desk ? (
          <a className={`${navLink} lg:hidden`} href={links.product}>
            {l.desk}
          </a>
        ) : (
          <>
            <a className={`${navLink} lg:hidden`} href={links.signIn}>
              {l.signIn}
            </a>
            <a className={`${navLink} lg:hidden`} href={links.signUp}>
              {l.createWorkspaceShort}
            </a>
          </>
        )}
      </PublicHeader>

      <main id="content" tabIndex={-1} className="flex-1">
        <Hero
          eyebrow={l.eyebrow}
          headline={l.headline}
          lead={l.lead}
          note={l.reassurance}
          actions={
            <>
              <a className={buttonClassName('primary', 'large')} href={l.desk ? links.product : links.signUp}>
                {l.desk ?? l.createWorkspace}
                <ArrowRight aria-hidden size={20} className="rtl:-scale-x-100" />
              </a>
              {l.tour}
            </>
          }
        >
          <EvidenceCard {...card} />
        </Hero>
        {children}
      </main>
      {footer}
    </div>
  );
}
