import { useTranslations } from '@credalent/i18n/react';
import type { HostStatus } from '../domain/hostMessage.ts';

// A word in the frame, never a blank one; role and live region so a screen reader hears it (WCAG 4.1.3).
export function HostState({ status }: { status: Exclude<HostStatus, 'ready'> }) {
  const t = useTranslations();
  return status === 'loading' ? (
    <output className="block p-4 text-body text-text-2">{t('mcpWidgets.loading')}</output>
  ) : (
    <p role="alert" className="p-4 text-body text-text">
      {t(status === 'refused' ? 'access.forbidden' : 'mcpWidgets.error')}
    </p>
  );
}
