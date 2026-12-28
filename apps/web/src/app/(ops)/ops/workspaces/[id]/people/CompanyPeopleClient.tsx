'use client';

import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';
import type { CompanyPeopleView, CompanyPersonRow } from '@/features/ops/domain/companyPeople.ts';
import { useCompanyPeopleController } from '@/features/ops/hooks/useCompanyPeopleController.ts';

/** A company's people with their filter and pages, "Help to sign in" and an invitation's "Send again" (AIV-P2-204). */
export function CompanyPeopleClient({
  workspaceId,
  rows,
  now,
  help,
}: {
  workspaceId: string;
  rows: CompanyPersonRow[];
  now: Date;
  help: CompanyPeopleView['help'];
}) {
  return <CompanyPeople view={useCompanyPeopleController(workspaceId, rows, now, help)} />;
}
