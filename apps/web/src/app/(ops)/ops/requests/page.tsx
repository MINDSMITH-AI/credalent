import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { roleRequestParamsSchema } from '@/features/ops/domain/roleRequests.ts';
import { listRoleRequests, platformOperator } from '@/server/operator';
import { RoleRequestsClient } from './RoleRequestsClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('role_requests.answer');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.requests.title') };
}

// The website's role requests (AIV-P5-016). Loading and error: loading.tsx and error.tsx beside this page.
export default async function RoleRequestsPage({ searchParams }: PageProps<'/ops/requests'>) {
  await platformOperator('role_requests.answer');
  const { filter, page } = roleRequestParamsSchema.parse(await searchParams);
  const list = await listRoleRequests(filter, page);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader title={t('ops.requests.title')} />
      <RoleRequestsClient list={list} />
    </>
  );
}
