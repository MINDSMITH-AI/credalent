import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { AuditLog } from '@/features/ops/components/AuditLog.tsx';
import { PageHeader } from '@credalent/ui';

// Shown inside the layout, which has already checked the policy and provides the translations: a provider of its own
// here would put the whole catalogue in the 403 response. It holds no log data.
export default async function AuditLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.audit.title')} description={t('ops.audit.subtitle')} />
      <AuditLog table={{ status: 'loading' }} />
    </>
  );
}
