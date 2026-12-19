import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Breadcrumb, PageLayout } from '@credalent/ui';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { LIBRARY_HREF } from '@/features/workspace-library/domain/definitionForm.ts';
import { competencyOptions, initialTemplate, skillOptions } from '@/features/workspace-library/domain/templateForm.ts';
import { loadTemplate } from '@/features/workspace-library/services/loadLibrary.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { settingsLocked } from '@/server/workspace';
import { TemplateFormClient } from '../../LibraryClients.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('workspaceLibrary.template.pageTitle'),
});

// A role template (AIV-P1-559): `new`, or a stored template by id. Admins only (`library.manage`); another workspace's
// id is the not-found page (404). Deviation: no artboard draws it.
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireScreen('settings');
  if (await settingsLocked()) return null;
  const { id } = await params;
  if (id !== 'new' && !z.uuid().safeParse(id).success) notFound();
  const opened = await loadTemplate(id === 'new' ? null : id);
  if (!opened || (id !== 'new' && !opened.template)) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const privateLabel = t('workspaceLibrary.list.origin.new');
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="up" href={LIBRARY_HREF as Route}>
              {t('workspaceLibrary.pageTitle')}
            </Link>,
            opened.template?.name ?? t('workspaceLibrary.template.newTitle'),
          ]}
        />
      }
      title={opened.template?.name ?? t('workspaceLibrary.template.newTitle')}
      description={t('workspaceLibrary.template.pageDescription')}
    >
      <TemplateFormClient
        key={id}
        id={opened.template?.id}
        initial={initialTemplate(opened.template)}
        competencies={competencyOptions(opened.library, privateLabel)}
        skills={skillOptions(opened.library, privateLabel)}
        backHref={LIBRARY_HREF}
      />
    </PageLayout>
  );
}
