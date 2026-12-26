import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { SUPPORT_SECTIONS, SupportAccessError } from '@credalent/workspaces';
import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import { z } from 'zod';
import { SupportSetup } from '@/features/ops/components/SupportSetup.tsx';
import { getWorkspaceFacts, platformOperator, supportSetup } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('workspace.look_inside');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.supportSetup.title') };
}

const query = z.object({
  section: z.enum(SUPPORT_SECTIONS).catch('settings'),
  page: z.coerce.number().int().min(1).catch(1),
});

// A workspace's setup while its admin allows it (AIV-P5-083, ADR-030). One section a request, so only what is opened is
// read and audited. Without the operator's own grant in force this is a 403 and nothing of the workspace is read.
export default async function SupportSetupPage({ params, searchParams }: PageProps<'/ops/workspaces/[id]/setup'>) {
  await platformOperator('workspace.look_inside');
  const id = z.uuid().safeParse((await params).id);
  const workspace = id.success ? await getWorkspaceFacts(id.data) : null;
  if (!workspace) notFound();
  const { section, page } = query.parse(await searchParams);
  const read = await supportSetup(workspace.id, section).catch((error: unknown) => {
    if (error instanceof SupportAccessError) forbidden();
    throw error;
  });
  return <SupportSetup workspace={{ id: workspace.id, name: workspace.name }} {...read} page={page} />;
}
