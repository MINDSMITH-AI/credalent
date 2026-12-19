'use client';

import './globals.css';
import { Logo } from '@credalent/ui';
import { CRASH_STRINGS } from '@/features/status-page/domain/errorSurface.ts';
import { useReportedError } from '@/features/status-page/hooks/useReportedError.ts';

// AIV-P1-347: the root layout itself threw (it reads the theme cookie and builds the catalogue), so there is no
// provider and no translation load here. Its own html and body, static English strings kept equal to en.json
// `errors.*` by errorSurface.test.ts. Never shows the error; the reference is the digest the server log has.

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = useReportedError(error, 'site');
  return (
    <html lang="en">
      <body className="bg-bg text-text">
        {/* React 19 hoists this meta into head. */}
        <meta name="robots" content="noindex" />
        <header className="px-4 py-5 md:px-6">
          <Logo wordmark={CRASH_STRINGS.wordmark} />
        </header>
        <main id="content" tabIndex={-1} className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8 md:px-6">
          <p className="font-mono text-meta text-text-2">{'500'}</p>
          <h1 className="font-display text-title tracking-tight text-balance">{CRASH_STRINGS.title}</h1>
          {digest && (
            <p className="font-mono text-meta text-text-2">
              {CRASH_STRINGS.reference} {digest}
            </p>
          )}
          <button
            type="button"
            onClick={retry}
            className="self-start rounded-control bg-action px-4 py-3 font-bold text-on-action"
          >
            {CRASH_STRINGS.retry}
          </button>
        </main>
      </body>
    </html>
  );
}
