import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EntryStatusBadge } from '@/features/ops/components/CatalogueEditor.tsx';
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
 * A record form's page header (AIV-P1-568): the list it belongs to, the title and, for a saved record, its status, its
 * version and where it is used (DESIGN.md Forms, Master data). `back` is the breadcrumb trail after "Master data".
 */
export async function RecordPage({
  title,
  back,
  record,
  children,
}: {
  title: string;
  back: { href: string; label: string }[];
  record?: { status: EntryStatus; version: number; used: { workspaces: number; jobs: number } | null };
  children: ReactNode;
}) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader
        breadcrumb={
          <nav aria-label={t('ops.workspaces.detail.breadcrumb')} className="text-meta text-text-2">
            {[{ href: '/ops/master-data', label: t('ops.catalogue.title') }, ...back].map((crumb, i) => (
              <span key={crumb.href}>
                {i > 0 && ' / '}
                <Link href={crumb.href as Route} className="underline underline-offset-2 hover:text-text">
                  {crumb.label}
                </Link>
              </span>
            ))}
          </nav>
        }
        title={title}
        description={
          record && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <EntryStatusBadge status={record.status} />
              <span>{t('ops.catalogue.editor.version', { version: record.version })}</span>
              <span>
                {record.used ? t('ops.catalogue.usage.counts', record.used) : t('ops.catalogue.usage.notAvailable')}
              </span>
            </span>
          )
        }
      />
      <div className="mt-6">{children}</div>
    </>
  );
}
