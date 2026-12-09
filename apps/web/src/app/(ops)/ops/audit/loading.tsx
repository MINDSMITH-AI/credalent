import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import { AuditLog } from '@/features/ops/components/AuditLog.tsx';
import { PageHeader } from '@credalent/ui';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';

// Shown inside the layout, which has already checked the policy; it holds no log data.
export default async function AuditLoading() {
  const [t, utc] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    intlConfig(defaultLocale, 'UTC'),
  ]);
  return (
    <>
      <PageHeader title={t('ops.audit.title')} />
      <RootIntl {...utc}>
        <AuditLog table={{ status: 'loading' }} />
      </RootIntl>
    </>
  );
}
