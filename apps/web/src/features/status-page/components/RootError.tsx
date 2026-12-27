import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Logo } from '@credalent/ui';
import type { ReactNode } from 'react';
import { ReferenceLine } from './ReferenceLine.tsx';
import { ERROR_ACTIONS, type ErrorSurface } from '../domain/errorSurface.ts';

// AIV-P1-347: a page threw while rendering and no closer boundary caught it. Never shows the error: its text may carry
// data. The reference is the digest the server log has. Inside a surface's own shell only the message is drawn; the
// site-wide fallback is a full page. Deviation from the 346 StatusPage: error boundaries must be client components, which
// cannot render that server layout, so this repeats its message block with the same tokens.
export function RootError({
  surface,
  digest,
  onRetry,
}: {
  surface: ErrorSurface;
  digest?: string | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('errors');
  const wordmark = useTranslations('shell')('wordmark');
  const action = ERROR_ACTIONS[surface];
  const message = (
    <>
      <p className="font-mono text-meta text-text-2">{'500'}</p>
      <p className="text-body text-text-2">{t('body')}</p>
      <ReferenceLine digest={digest} />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button onClick={onRetry}>{t('retry')}</Button>
        {action.href ? (
          <a href={action.href} className={buttonClassName('secondary')}>
            {t(action.key)}
          </a>
        ) : (
          <p className="text-body text-text-2">{t(action.key)}</p>
        )}
      </div>
    </>
  );
  return (
    <Frame full={surface === 'site'} wordmark={wordmark}>
      {/* An error page is never indexed; React hoists this into the head. */}
      <meta name="robots" content="noindex" />
      <h1 className="font-display text-title tracking-tight text-balance in-data-compact:text-section in-data-compact:tracking-normal">
        {t('title')}
      </h1>
      {message}
    </Frame>
  );
}

function Frame({ full, wordmark, children }: { full: boolean; wordmark: string; children: ReactNode }) {
  if (!full) return <div className="flex max-w-md flex-col gap-4">{children}</div>;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="px-4 py-5 md:px-6">
        <Logo wordmark={wordmark} />
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 md:px-6"
      >
        {children}
      </main>
    </div>
  );
}
