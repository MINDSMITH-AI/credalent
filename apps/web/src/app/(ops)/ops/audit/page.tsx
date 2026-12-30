import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { auditHref, auditParamsSchema, badDays, toEntryQuery } from '@/features/ops/domain/audit.ts';
import { PageHeader } from '@credalent/ui';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';
import { listPlatformAudit, platformOperator } from '@/server/operator';
import { AuditClient } from './AuditClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('audit.read');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.audit.title') };
}

// The platform audit log (AIV-P2-054, ADR-012 point 8). Loading and error states: loading.tsx and error.tsx beside this
// page. Reading the log is platform metadata and is not itself audited.
export default async function AuditPage({ searchParams }: PageProps<'/ops/audit'>) {
  await platformOperator('audit.read');
  const raw = await searchParams;
  const params = auditParamsSchema.parse(raw);
  // Every given parameter must be one the page keeps, as written: an empty (an unset GET form field), repeated, malformed
  // or unknown one is dropped, and a day typed as "8 December 2026" becomes its ISO day, so the URL is the canonical one.
  // A hand-typed day that cannot be read is replaced by the word "invalid", so its text leaves the address; the field is
  // marked and no entry is shown. The form itself never sends one (useAuditDatesController).
  const invalid = badDays(raw);
  const canonical = { ...params, ...(invalid.from && { from: 'invalid' }), ...(invalid.to && { to: 'invalid' }) };
  const kept: Record<string, string | undefined> = canonical;
  if (!Object.entries(raw).every(([key, value]) => value !== '' && value === kept[key]))
    redirect(auditHref(canonical) as Route);
  const [t, utc, { rows, nextCursor, operators }] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    intlConfig(defaultLocale, 'UTC'),
    listPlatformAudit(toEntryQuery(params)),
  ]);
  return (
    <>
      <PageHeader title={t('ops.audit.title')} />
      {/* The log is bucketed by UTC day, so its times and day filters read in UTC, stated beside them (AIV-P1-353). */}
      <RootIntl {...utc}>
        <AuditClient
          filters={{ params, operators, invalid }}
          table={{
            status: 'ready',
            rows,
            filtered: Object.values(params).some(Boolean),
            // shortcut: a log of exactly 10, 20… entries offers "Next page" to an empty last page (keyset paging has no
            // count); add a look-ahead row to the read when operators find it confusing.
            nextHref: nextCursor && auditHref({ ...params, cursor: nextCursor }),
          }}
        />
      </RootIntl>
    </>
  );
}
