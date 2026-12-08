import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName } from '@credalent/ui';
import type { ReactNode } from 'react';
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
  const action = ERROR_ACTIONS[surface];
  const message = (
    <>
      <p className="font-mono text-meta text-text-2">{'500'}</p>
      <p className="text-body text-text-2">{t('body')}</p>
      {digest && <p className="font-mono text-meta text-text-2">{t('reference', { digest })}</p>}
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
    <Frame full={surface === 'site'}>
      <h1 className="font-display text-title tracking-tight text-balance">{t('title')}</h1>
      {message}
    </Frame>
  );
}

function Frame({ full, children }: { full: boolean; children: ReactNode }) {
  if (!full) return <div className="flex max-w-md flex-col gap-4 py-10">{children}</div>;
  return (
    <main
      id="content"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-6"
    >
      {children}
    </main>
  );
}
