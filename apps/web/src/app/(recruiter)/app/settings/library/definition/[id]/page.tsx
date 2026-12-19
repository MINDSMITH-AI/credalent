import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { DEFINITION_KINDS, type DefinitionKind } from '@credalent/jobs';
import { Breadcrumb, PageLayout } from '@credalent/ui';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { definitionHref, LIBRARY_HREF, openForm } from '@/features/workspace-library/domain/definitionForm.ts';
import { loadDefinition } from '@/features/workspace-library/services/loadLibrary.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { settingsLocked } from '@/server/workspace';
import { DefinitionFormClient } from '../../LibraryClients.tsx';

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('workspaceLibrary.form.pageTitle'),
});

const query = z.object({
  kind: z.enum(DEFINITION_KINDS).catch('skill'),
  mode: z.enum(['extends', 'overrides']).optional(),
  pack: z.string().max(48).catch(''),
  key: z.string().max(120).optional(),
});

// A workspace definition (AIV-P1-559): `new` with a kind is a private one, `new` with a mode, a pack and a key is an
// override or an extension of that platform entry, and an id is a stored definition. Admins only (`library.manage`).
// Another workspace's id is the not-found page (404), as an id that does not exist. Deviation: no artboard draws it.
export default async function DefinitionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireScreen('settings');
  if (await settingsLocked()) return null;
  const { id } = await params;
  const q = query.parse(
    Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])),
  );
  const target =
    id === 'new'
      ? q.mode && q.key
        ? { kind: q.kind, packKey: q.kind === 'skill' ? '' : q.pack, key: q.key }
        : null
      : z.uuid().safeParse(id).success
        ? { id }
        : undefined;
  if (target === undefined) notFound();
  const opened = await loadDefinition(target);
  if (!opened || (target && !opened.view)) notFound();
  // An override of a platform entry the workspace already defined opens that definition.
  if (id === 'new' && opened.view?.definition) redirect(definitionHref(opened.view.definition.id) as Route);
  const form = openForm(opened.view, { kind: q.kind as DefinitionKind, mode: q.mode ?? 'new' });
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const kind = form.identity.kind;
  return (
    <PageLayout
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="up" href={LIBRARY_HREF as Route}>
              {t('workspaceLibrary.pageTitle')}
            </Link>,
            form.title || t(`workspaceLibrary.form.newTitle.${kind}`),
          ]}
        />
      }
      title={form.title || t(`workspaceLibrary.form.newTitle.${kind}`)}
      description={t(`workspaceLibrary.form.pageDescription.${form.identity.mode}`)}
    >
      <DefinitionFormClient
        // The same page for another definition is a new form: its values are state.
        key={`${id}:${form.identity.kind}:${form.identity.mode}:${form.identity.packKey}`}
        identity={form.identity}
        initial={form.initial}
        platform={form.platform}
        stored={form.stored}
        backHref={LIBRARY_HREF}
      />
    </PageLayout>
  );
}
