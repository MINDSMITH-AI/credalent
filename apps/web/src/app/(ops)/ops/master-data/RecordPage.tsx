import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import { ArrowLeft } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EntryStatusBadge } from '@/features/ops/components/CatalogueEditor.tsx';
import { VersionHistoryLink } from '@/features/ops/components/MasterDataFrame.tsx';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import type { EntryStatus } from '@/features/ops/domain/catalogueEditor.ts';
import { catalogueEditorView, catalogueUsage, platformOperator } from '@/server/operator';

/** The live catalogue every record form is opened on. Operators only: anyone else gets a 403 before anything is read. */
export async function recordModel() {
  await platformOperator();
  const [view, usage] = await Promise.all([
    catalogueEditorView(),
    // A failed usage read leaves the form working; the Archive dialog then shows no count rather than a wrong zero.
    catalogueUsage().catch(() => undefined),
  ]);
  return tablesModel(view, usage);
}

/**
 * An editor's header, from the owner's mockups docs/01-design/artboards/master-data/edit-*.png (AIV-P1-683): the
 * breadcrumb (← Master data / the list / the entry), "Edit job type" or "Add a job type", the entry's name under it with
 * its status and the published version, and Version history at the top right. `trail` is the breadcrumb after Master
 * data; `record` is absent while adding. Deviation: the entry is the breadcrumb's current page, so it is text, not a link
 * to itself (the mockups underline it).
 */
export async function RecordPage({
  title,
  trail,
  record,
  children,
}: {
  title: string;
  trail: { href: string; label: string }[];
  record?: { name: string; status: EntryStatus; version: number };
  children: ReactNode;
}) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const crumbs = [{ href: '/ops/master-data', label: t('ops.catalogue.title') }, ...trail];
  return (
    <>
      <PageHeader
        breadcrumb={
          <nav aria-label={t('ops.workspaces.detail.breadcrumb')}>
            <ol className="flex flex-wrap items-center gap-2 text-body text-text-2">
              <li aria-hidden="true">
                <ArrowLeft className="size-4" />
              </li>
              {crumbs.map((crumb) => (
                <li key={crumb.href} className="flex items-center gap-2">
                  <Link href={crumb.href as Route} className="underline underline-offset-2 hover:text-text">
                    {crumb.label}
                  </Link>
                  <span aria-hidden="true">{'/'}</span>
                </li>
              ))}
              <li aria-current="page" className="text-text">
                {record?.name ?? title}
              </li>
            </ol>
          </nav>
        }
        title={title}
        description={
          record && (
            <span className="flex flex-col gap-2">
              <span className="text-body text-text">{record.name}</span>
              <span className="flex flex-wrap items-center gap-3 text-body text-text-2">
                <EntryStatusBadge status={record.status} />
                {t('ops.catalogue.editor.version', { version: record.version })}
              </span>
            </span>
          )
        }
        actions={<VersionHistoryLink />}
      />
      {children}
    </>
  );
}
