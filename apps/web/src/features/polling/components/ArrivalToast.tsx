// The pop-up every signed-in shell shows when its bell's number rises while a page is open (AIV-P2-247). It carries
// the count only, never a notification's words (AGENTS.md 1.2): those stay behind the bell.
// No artboard draws it: it is the shared Toast in the tone of the "act now" banner (A-NotifyNew.dc.html).
import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Toast, ToastProvider } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

/** The timer waits while the toast is hovered or has the focus. */
const SHOWN_MS = 6000;

type Props = {
  /** How many arrived; none shows nothing. */
  count: number;
  onSeen: () => void;
} & ({ href: string; onView?: undefined } | { href?: undefined; onView: () => void });

export function ArrivalToast({ count, onSeen, href, onView }: Props) {
  const t = useTranslations('arrivals');
  return (
    <ToastProvider toastLabel={t('label')} regionLabel={t('region')}>
      <Toast
        tone="warn"
        lead={t('lead')}
        title={t('title', { count })}
        closeLabel={t('close')}
        duration={SHOWN_MS}
        open={count > 0}
        onOpenChange={(open) => {
          if (!open) onSeen();
        }}
        action={{
          altText: t('viewAlt'),
          children: href ? (
            <Link href={href as Route} className={buttonClassName('secondary')}>
              {t('view')}
            </Link>
          ) : (
            <Button variant="secondary" onClick={onView}>
              {t('view')}
            </Button>
          ),
        }}
      />
    </ToastProvider>
  );
}
