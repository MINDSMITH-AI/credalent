import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';

// Shown inside the layout, which has already checked the policy; it holds no name or email: a skeleton of the table.
export default async function CompanyPeopleLoading() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.companyPeople.metaTitle')} />
      <CompanyPeople state={{ loading: true }} />
    </>
  );
}
