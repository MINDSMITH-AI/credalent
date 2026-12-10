import { defaultLocale, defaultTimeZone, dir, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';
import { readTheme } from '@/features/shell/services/request.ts';
import { siteOrigin } from '@/server/seo';
import './globals.css';

// DESIGN.md typography: Bricolage Grotesque headings, Hanken Grotesk text, JetBrains Mono for evidence.
// Self-hosted, not next/font/google: Google Fonts serves differently instanced variable files from run to run, which
// moved glyphs by a pixel and failed visual snapshots at random (AIV-P0-921). The files are the OFL variable fonts of
// google/fonts@7af0d90 (ofl/<family>/*[wght].ttf), Bricolage first pinned with `fonttools varLib.instancer
// opsz=96 wdth=100` (Google's own pin), each then converted with every glyph, feature and name kept (licence fields):
// `pyftsubset <ttf> --unicodes='*' --layout-features='*' --name-IDs='*' --no-hinting --flavor=woff2`.
const bricolage = localFont({
  src: './fonts/bricolage-grotesque.woff2',
  weight: '200 800',
  variable: '--font-bricolage',
});
const hanken = localFont({ src: './fonts/hanken-grotesk.woff2', weight: '100 900', variable: '--font-hanken' });
const jetbrains = localFont({ src: './fonts/jetbrains-mono.woff2', weight: '100 800', variable: '--font-jetbrains' });

// shortcut: every visitor gets the default locale, until a per-user language exists (sign-in, AIV-P1). The time zone is the
// workspace's inside /app (its own layout, AIV-P1-353); pages outside it have no workspace and use the default zone.
const locale = defaultLocale;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(locale, defaultTimeZone);
  // Every route family inherits the template (AIV-P1-336); the operator console and the page's own entity add to it.
  return {
    // Canonical and social-image links are absolute (AIV-P5-005).
    metadataBase: new URL(siteOrigin()),
    title: { template: t('shell.titleTemplate'), default: t('app.title') },
    description: t('app.description'),
  };
}

// An explicit theme comes from the cookie on the server, so the first paint already has it (no flash).
// shortcut: reading the cookie makes every route render dynamically; revisit for the marketing and candidate sites
// (static pages with an inline theme script, or a theme read only in the /app layout).
export default async function RootLayout({ children }: { children: ReactNode }) {
  // Only the strings the error page reads (RootError and its logo) cross to the client; nested layouts bring their own provider.
  const { messages, ...intl } = await intlConfig(locale, defaultTimeZone);
  const { errors } = messages;
  const t = await getTranslations(locale, defaultTimeZone);
  const theme = await readTheme();
  return (
    <html
      lang={locale}
      dir={dir(locale)}
      // No cookie: no attribute, and the tokens follow prefers-color-scheme in CSS, so no script and no flash (AIV-P1-355).
      data-theme={theme === 'system' ? undefined : theme}
      className={`${bricolage.variable} ${hanken.variable} ${jetbrains.variable}`}
    >
      <body>
        {/* On every page (AIV-P1-346); each page's main is `id="content"`. */}
        <a
          href="#content"
          className="sr-only rounded-control bg-action px-3 py-2 font-semibold text-on-action focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 print:hidden"
        >
          {t('shell.skipToContent')}
        </a>
        <RootIntl {...intl} messages={{ errors, shell: { wordmark: messages.shell.wordmark } }}>
          {children}
        </RootIntl>
      </body>
    </html>
  );
}
