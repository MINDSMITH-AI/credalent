import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import { z } from 'zod';
import { AuditLog } from '@/features/ops/components/AuditLog.tsx';
import { toEntryQuery } from '@/features/ops/domain/audit.ts';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';
import { listPlatformAudit, platformOperator } from '@/server/operator';
import { openCompany } from '../openCompany.ts';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('audit.read');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.workspaces.tabs.activity') };
}

const query = z.object({ cursor: z.uuid().optional().catch(undefined) });

// The audit log of one company (AIV-P2-245): entries about it, and those under another record's id that name it (an
// invoice, a subscription, a support request). What the role may not see is kept back as on the audit log page.
export default async function CompanyActivityPage({
  params,
  searchParams,
}: PageProps<'/ops/workspaces/[id]/activity'>) {
  await platformOperator('audit.read');
  const asked = await searchParams;
  const { workspace } = await openCompany(params, asked);
  const { cursor } = query.parse(asked);
  const [utc, { rows, nextCursor }] = await Promise.all([
    intlConfig(defaultLocale, 'UTC'),
    listPlatformAudit(toEntryQuery({ target: workspace.id, cursor })),
  ]);
  const base = companyTabHref(workspace.id, 'activity');
  return (
    // Times read in UTC, stated beside them, as on the audit log (AIV-P1-353).
    <RootIntl {...utc}>
      <AuditLog
        table={{
          status: 'ready',
          rows,
          filtered: false,
          nextHref: nextCursor && `${base}?cursor=${nextCursor}`,
          firstHref: cursor && base,
        }}
      />
    </RootIntl>
  );
}
