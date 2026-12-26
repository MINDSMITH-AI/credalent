import { OperatorTeam } from '@/features/ops/components/OperatorTeam.tsx';
import { PageHeader } from '@credalent/ui';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';

// Shown inside the layout, which has already checked the policy; it holds no name or email: a skeleton of the table.
export default async function TeamLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.team.title')} />
      <OperatorTeam state={{ loading: true }} />
    </>
  );
}
