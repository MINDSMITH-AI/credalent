import type { ReactNode } from 'react';
import { Logo } from './Logo.tsx';
import { cx } from './cx.ts';

export type PublicFooterProps = {
  /** "© 2026 Credalent". */
  copyright: string;
  wordmark?: string;
  /** "Data stays in the UAE"; empty on dev and test, which make no such claim (AIV-P1-454). */
  residency: string;
  navLabel: string;
  /** The page's own links, then Privacy, Terms and Contact; the audience switch (For candidates, For recruiters) is one of them. */
  links: readonly { label: string; href: string }[];
  /** The theme switch (System, Light, Dark). */
  themeControl: ReactNode;
  columnClassName: string;
};

const link = 'inline-flex min-h-11 items-center text-text-2 hover:text-text';

/** AIV-P1-334: the footer of every public page; the contentinfo landmark. */
export function PublicFooter({
  copyright,
  wordmark,
  residency,
  navLabel,
  links,
  themeControl,
  columnClassName,
}: PublicFooterProps) {
  return (
    <footer className="border-t border-border">
      <div
        className={cx(
          columnClassName,
          'flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-10 text-body text-text-2',
        )}
      >
        {wordmark && <Logo wordmark={wordmark} />}
        <p className="flex flex-col text-meta">
          <span>{copyright}</span>
          {residency && <span>{residency}</span>}
        </p>
        <nav aria-label={navLabel}>
          <ul className="flex flex-wrap gap-x-5">
            {links.map(({ label, href }) => (
              <li key={label}>
                <a className={link} href={href}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {themeControl}
      </div>
    </footer>
  );
}
