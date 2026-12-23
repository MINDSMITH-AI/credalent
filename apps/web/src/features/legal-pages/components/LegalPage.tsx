// AIV-P1-492: Privacy, Terms and Contact. No artboard draws them: the website's text-page pattern (the shared public header
// and footer, one 720 px reading column). Deviation: the header carries the three notices as its links, not the website's
// section anchors, so a reader can move between them.
import { buttonClassName, Logo, PublicFooter, PublicHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { navLink } from '@/features/marketing-home/domain/layout.ts';
import type { ReactNode } from 'react';

// The page frame's width and gutter, as PageContainer's (AIV-P1-694).
const frame = 'mx-auto w-full max-w-page px-4 md:px-6';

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
  /** `code` is a request to copy, `items` a list: the developer page (AIV-P2-172) uses them. */
  sections: {
    key: string;
    title: string;
    body: string;
    mailto?: string | undefined;
    code?: string | undefined;
    items?: string[] | undefined;
  }[];
  themeControl: ReactNode;
};

export function LegalPage({ labels, nav, title, updated, sections, themeControl }: LegalPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <PublicHeader
        columnClassName={frame}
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
      <main id="content" tabIndex={-1} className={`${frame} flex-1 pt-8 pb-12`}>
        <article className="max-w-180">
          <h1 className="font-display text-legal font-bold text-balance">{title}</h1>
          <p className="mt-3 text-meta text-text-2">{updated}</p>
          {sections.map((s) => (
            <section key={s.key} className="mt-8 border-t border-border-strong pt-7" aria-labelledby={`legal-${s.key}`}>
              <h2 id={`legal-${s.key}`} className="font-display text-section">
                {s.title}
              </h2>
              <p className="mt-3 text-lead leading-relaxed text-text-2">{s.body}</p>
              {s.code && (
                <pre
                  dir="ltr"
                  // Wrapped, so nothing scrolls sideways for the keyboard to miss.
                  className="mt-3 rounded-control border border-border bg-surface-subtle p-4 font-mono text-meta whitespace-pre-wrap wrap-anywhere"
                >
                  <code>{s.code}</code>
                </pre>
              )}
              {s.items && (
                <ul className="mt-3 flex list-disc flex-col gap-1.5 ps-5 text-body text-text-2">
                  {s.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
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
        wordmark={labels.wordmark}
        columnClassName={frame}
        navLabel={labels.footerNav}
        links={nav.map((n) => ({ label: n.label, href: n.href }))}
        copyright={labels.copyright}
        residency={labels.residency}
        themeControl={themeControl}
      />
    </div>
  );
}
