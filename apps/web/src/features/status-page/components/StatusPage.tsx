// AIV-P1-346: the one branded page for a 4xx state on every surface. No artboard draws it; it is ported from the SignIn
// page's logo (AuthPage.tsx) on the plain page background, with the shared public footer (AIV-P1-451). Deviations: the
// logo is not a link (home is the recruiter marketing page, wrong for a candidate or a client link holder); no header
// navigation and no theme switch, which this page has nothing to put in or remember; the status icon is a plain circle-and-bar glyph. AIV-P1-347's
// 5xx pages reuse this layout.
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Logo, PublicFooter } from '@credalent/ui';
import type { ReactNode } from 'react';
import { policyLinks } from '@/features/marketing-home/domain/links.ts';

type StatusPageProps = {
  /** The HTTP status the page answers with, shown as text; none when the page is not an error response. */
  code?: string;
  title: string;
  body?: string;
  /** The page's actions: one primary at most, the rest secondary. */
  children?: ReactNode;
  /** Inside a surface's own shell (its logo, footer and main): only the message is drawn. */
  inShell?: boolean;
};

export async function StatusPage({ code, title, body, children, inShell }: StatusPageProps) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const message = (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-8 text-text-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 7.5v5.5M12 16.5h.01" />
      </svg>
      {code && <p className="font-mono text-meta text-text-2">{code}</p>}
      <h1 className="font-display text-title tracking-tight text-balance in-data-compact:text-section in-data-compact:tracking-normal">
        {title}
      </h1>
      {body && <p className="text-body text-text-2">{body}</p>}
      {children && <div className="mt-2 flex flex-wrap items-center gap-3">{children}</div>}
    </>
  );
  if (inShell) return <div className="flex max-w-md flex-col gap-4">{message}</div>;
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <header className="border-b border-border bg-surface px-4 py-5 md:px-6">
        <Logo wordmark={t('shell.wordmark')} />
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-8 md:px-6"
      >
        {message}
      </main>
      <PublicFooter
        columnClassName="mx-auto w-full max-w-page px-4 md:px-6"
        copyright={t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() })}
        residency={t('publicShell.footer.residency')}
        navLabel={t('publicShell.footer.label')}
        links={policyLinks.map(({ key, href }) => ({ label: t(`publicShell.footer.${key}`), href }))}
        themeControl={null}
      />
    </div>
  );
}
