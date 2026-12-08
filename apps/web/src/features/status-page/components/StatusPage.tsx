// AIV-P1-346: the one branded page for a 4xx state on every surface. No artboard draws it; it is ported from the SignIn
// page's logo tile and wordmark (AuthPage.tsx) on the plain page background. Deviations: the logo is not a link (home is
// the recruiter marketing page, wrong for a candidate or a client link holder); the footer is the copyright line only
// until the shared footer ticket of epic #1153 lands; the status icon is a plain circle-and-bar glyph. AIV-P1-347's
// 5xx pages reuse this layout.
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import Image from 'next/image';
import type { ReactNode } from 'react';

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
      <h1 className="font-display text-title tracking-tight text-balance">{title}</h1>
      {body && <p className="text-body text-text-2">{body}</p>}
      {children && <div className="mt-2 flex flex-wrap items-center gap-3">{children}</div>}
    </>
  );
  if (inShell) return <div className="flex max-w-md flex-col gap-4 py-10">{message}</div>;
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <header className="px-[clamp(20px,4vw,40px)] py-5">
        <span className="flex items-center gap-2.5 font-display text-[20px] font-bold tracking-[-0.01em]">
          <Image
            src="/brand/credalent-mark.png"
            alt=""
            width={34}
            height={34}
            className="rounded-[9px] ring-1 ring-border-strong"
          />
          {t('shell.wordmark')}
        </span>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-6 py-10"
      >
        {message}
      </main>
      <footer className="px-[clamp(20px,4vw,40px)] py-5 text-meta text-text-2">
        {t('home.footer.copyright', { year: new Date().getUTCFullYear() })}
      </footer>
    </div>
  );
}
