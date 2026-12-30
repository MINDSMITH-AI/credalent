// The two halves of "Notifications", as the artboards' tab row: each is its own page.
import { useTranslations } from '@credalent/i18n/react';
import { PageTabs } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

const HREFS = { messages: '/ops/notifications', automatic: '/ops/notifications/automatic' } as const;

export function MessageTabs({ current }: { current: keyof typeof HREFS }) {
  const t = useTranslations('ops.messages.tabs');
  return (
    <PageTabs
      label={t('label')}
      current={HREFS[current]}
      tabs={(['messages', 'automatic'] as const).map((id) => ({ href: HREFS[id], label: t(id) }))}
      renderLink={(href, props) => <Link href={href as Route} {...props} />}
    />
  );
}
