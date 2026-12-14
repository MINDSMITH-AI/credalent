// AIV-P1-492: Privacy, Terms and Contact. No artboard draws them: the website's text-page pattern (the shared public header
// and footer, one 720 px reading column). Deviation: the header carries the three notices as its links, not the website's
// section anchors, so a reader can move between them.
import { buttonClassName, Logo, PublicFooter, PublicHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { column } from '@/features/marketing-home/domain/layout.ts';
import type { ReactNode } from 'react';

export type LegalPageProps = {
  labels: {
    wordmark: string;
    home: string;
    menu: string;
    nav: string;
    footerNav: string;
    copyright: string;
    residency: string;
  };
  /** The three notices, the open one marked. */
  nav: { key: string; label: string; href: string; current: boolean }[];
  title: string;
  updated: string;
  sections: { key: string; title: string; body: string; mailto?: string | undefined }[];
  themeControl: ReactNode;
};

const navLink =
  'inline-flex min-h-11 items-center px-1.5 font-medium text-text-2 hover:text-text aria-[current=page]:text-text aria-[current=page]:underline aria-[current=page]:underline-offset-8';

export function LegalPage({ labels, nav, title, updated, sections, themeControl }: LegalPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <PublicHeader
        columnClassName={column}
        logo={
          <Link href="/" aria-label={labels.home} className="inline-flex min-h-11 items-center rounded-control">
            <Logo wordmark={labels.wordmark} />
          </Link>
        }
        menuLabel={labels.menu}
        navLabel={labels.nav}
        navClassName="md:gap-x-4"
      >
        {nav.map((n) => (
          <Link key={n.key} href={n.href as Route} aria-current={n.current ? 'page' : undefined} className={navLink}>
            {n.label}
          </Link>
        ))}
      </PublicHeader>
      <main id="content" tabIndex={-1} className={`${column} flex-1 py-[clamp(32px,6vw,72px)]`}>
        <article className="max-w-180">
          <h1 className="font-display text-[clamp(32px,4vw,44px)] leading-[1.1] font-bold tracking-[-0.025em] text-balance">
            {title}
          </h1>
          <p className="mt-3 text-meta text-text-2">{updated}</p>
          {sections.map((s) => (
            <section key={s.key} className="mt-8" aria-labelledby={`legal-${s.key}`}>
              <h2 id={`legal-${s.key}`} className="font-display text-title tracking-tight">
                {s.title}
              </h2>
              <p className="mt-2 text-body text-text-2">{s.body}</p>
              {s.mailto && (
                <a href={`mailto:${s.mailto}`} className={`${buttonClassName('secondary')} mt-3`}>
                  {s.mailto}
                </a>
              )}
            </section>
          ))}
        </article>
      </main>
      <PublicFooter
        columnClassName={column}
        navLabel={labels.footerNav}
        links={nav.map((n) => ({ label: n.label, href: n.href }))}
        copyright={labels.copyright}
        residency={labels.residency}
        themeControl={themeControl}
      />
    </div>
  );
}
