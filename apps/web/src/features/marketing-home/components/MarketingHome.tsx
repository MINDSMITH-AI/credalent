// AIV-P1-516: the website, ported from R-Website (docs/01-design/artboards/R-Website.dc.html). The header and footer are
// the shared PublicHeader and PublicFooter (AIV-P1-334). Deviations, each for a rule or a later ticket:
// - the header's "Create workspace" stays secondary and the hero's "Create your workspace" is the page's one primary (DESIGN.md:
//   one primary per view), where the artboard draws a primary in both; the header also links Job families and Why trust it;
// - the "Evidence-based hiring" chip has no icon (the shared Chip takes one, none is drawn yet);
// - the call to action reads "Create your workspace", where the artboard says "Start a pilot": the copy lint keeps
//   one name for creating a workspace;
// - the hero's second button reads "See the product" and scrolls to How it works (the app, for a signed-in
//   recruiter), where the artboard's "See a candidate" opens a
//   candidate profile Credalent has no public sample of; the hero card keeps its bar, competency, strength and provenance
//   (the entrance and highlighter motion of DESIGN.md) where the artboard draws a ring and one sentence;
// - a signed-in recruiter sees "Go to your desk" in the header and the hero's first button instead of Sign in and Create
//   workspace (AIV-P1-493), which the artboard does not draw;
// - the Job families table and its request dialog (AIV-P5-014) and the trust principles are kept: the artboard does not
//   draw them, and the first is a built feature;
// - the claims-tests-work line is gone: the artboard has no such section, so the highlighter marks only the hero card's
//   cited words.
// Deviation from the Landing artboard: on a phone the links sit behind a Menu button and Sign in and Create workspace move
// into it, so the header is one row at 360 px (WCAG 2.2 reflow; AIV-P1-334). The hero owns the one primary button.
// Deviation from the Landing artboard: no "For candidates" link while pilot mode closes the candidate site (AIV-P2-094).
import { buttonClassName, Chip, Logo, PublicHeader } from '@credalent/ui';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { column } from '../domain/layout.ts';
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
  seeProduct: string;
  /** Where "See the product" goes: the app for a signed-in recruiter, the How it works section for a visitor. */
  seeProductHref: string;
  reassurance: string;
};

export type MarketingHomeProps = {
  labels: MarketingHomeLabels;
  card: EvidenceCardProps;
  children?: ReactNode;
  /** Rendered after <main>, so it is the page's contentinfo landmark. */
  footer: ReactNode;
};

const step = (n: number) => ({ '--mk-step': n }) as CSSProperties;

const arrow = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-4.5 flex-none transition-transform duration-motion ease-case group-hover:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

// The ink underline draws in from the start edge on hover, as on the artboard's .wlink.
const navLink =
  'inline-flex min-h-11 items-center px-1.5 font-medium text-text-2 hover:text-text ' +
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-position-[6px_calc(100%-10px)] rtl:bg-position-[calc(100%-6px)_calc(100%-10px)] bg-size-[0_1.5px] ' +
  'transition-[background-size,color] duration-240 ease-case hover:bg-size-[calc(100%-12px)_1.5px] motion-reduce:transition-none';

/** The website (Landing artboard): header, hero and the sections the page passes as children. */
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
        navClassName="md:gap-x-4"
        actions={
          <div className="flex items-center gap-2">
            {l.desk ? (
              <a
                className={`${buttonClassName('secondary', 'compact')} md:h-10 md:px-3.5 md:text-body max-md:hidden`}
                href={links.product}
              >
                {l.desk}
              </a>
            ) : (
              <>
                <a className={`${buttonClassName('ghost')} max-md:hidden`} href={links.signIn}>
                  {l.signIn}
                </a>
                <a
                  className={`${buttonClassName('secondary', 'compact')} md:h-10 md:px-3.5 md:text-body max-md:hidden`}
                  href={links.signUp}
                >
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
          </a>
        )}
        {/* Sign in and Create workspace sit in the opened menu on a phone, so the header row is the logo and Menu. */}
        {l.desk ? (
          <a className={`${navLink} md:hidden`} href={links.product}>
            {l.desk}
          </a>
        ) : (
          <>
            <a className={`${navLink} md:hidden`} href={links.signIn}>
              {l.signIn}
            </a>
            <a className={`${navLink} md:hidden`} href={links.signUp}>
              {l.createWorkspaceShort}
            </a>
          </>
        )}
      </PublicHeader>

      <main id="content" tabIndex={-1} className="flex-1">
        <section className={`${column} flex flex-wrap items-center gap-x-14 gap-y-12 py-[clamp(48px,7vw,96px)]`}>
          <div className="flex min-w-0 flex-[6_1_440px] flex-col gap-6">
            <span className="mk-rise self-start" style={step(0)}>
              <Chip tone="info">{l.eyebrow}</Chip>
            </span>
            <h1
              className="mk-rise font-display text-[clamp(44px,6.4vw,84px)] leading-[1.02] font-bold tracking-[-0.035em] text-balance"
              style={step(0)}
            >
              {l.headline}
            </h1>
            <p
              className="mk-rise max-w-[54ch] text-[clamp(17px,1.5vw,20px)] leading-normal text-text-2"
              style={step(1)}
            >
              {l.lead}
            </p>
            <div className="mk-rise flex flex-wrap gap-3" style={step(2)}>
              <a
                className={`group ${buttonClassName('primary', 'touch')}`}
                href={l.desk ? links.product : links.signUp}
              >
                {l.desk ?? l.createWorkspace}
                {arrow}
              </a>
              <a className={buttonClassName('secondary', 'touch')} href={l.seeProductHref}>
                {l.seeProduct}
              </a>
            </div>
            <p className="mk-rise text-body text-text-2" style={step(3)}>
              {l.reassurance}
            </p>
          </div>
          <div className="mk-rise min-w-0 flex-[5_1_380px]" style={step(4)}>
            <EvidenceCard {...card} />
          </div>
        </section>
        {children}
      </main>
      {footer}
    </div>
  );
}
