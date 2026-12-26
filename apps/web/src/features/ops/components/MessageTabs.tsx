// The two halves of "Notifications", as the artboards' tab row: each is its own page.
import { useTranslations } from '@credalent/i18n/react';
import Link from 'next/link';

export function MessageTabs({ current }: { current: 'messages' | 'automatic' }) {
  const t = useTranslations('ops.messages.tabs');
  return (
    <nav aria-label={t('label')} className="flex gap-1 border-b border-border">
      {(
        [
          ['messages', '/ops/notifications'],
          ['automatic', '/ops/notifications/automatic'],
        ] as const
      ).map(([id, href]) => (
        <Link
          key={id}
          href={href}
          aria-current={id === current ? 'page' : undefined}
          className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-label font-bold ${
            id === current ? 'border-action text-text' : 'border-transparent text-text-2'
          }`}
        >
          {t(id)}
        </Link>
      ))}
    </nav>
  );
}
