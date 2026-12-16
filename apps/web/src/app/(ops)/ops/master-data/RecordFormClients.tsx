'use client';

import { CompetencyRecordForm } from '@/features/ops/components/CompetencyRecordForm.tsx';
import { JobTypeRecordForm } from '@/features/ops/components/JobTypeRecordForm.tsx';
import { PackRecordForm } from '@/features/ops/components/PackRecordForm.tsx';
import type { CompetencyRow, DraftModel, JobTypeRow, PackRow } from '@/features/ops/domain/catalogueEditor.ts';
import { useCompetencyForm, useJobTypeForm, usePackForm } from '@/features/ops/hooks/useRecordForms.ts';

// The record form pages' client side (AIV-P1-568): a controller hook wired to its presentational form. Each page passes
// `key={draft.version}`, so a reload after a stale save opens the form on the latest record.

export function PackFormClient({ draft, row }: { draft: DraftModel; row?: PackRow | undefined }) {
  return <PackRecordForm draft={draft} row={row} {...usePackForm(draft, row)} />;
}

export function JobTypeFormClient({ draft, row }: { draft: DraftModel; row?: JobTypeRow | undefined }) {
  return <JobTypeRecordForm draft={draft} row={row} {...useJobTypeForm(draft, row)} />;
}

export function CompetencyFormClient({
  draft,
  packKey,
  row,
}: {
  draft: DraftModel;
  packKey: string;
  row?: CompetencyRow | undefined;
}) {
  return <CompetencyRecordForm draft={draft} packKey={packKey} row={row} {...useCompetencyForm(draft, packKey, row)} />;
}
