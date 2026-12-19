'use client';

import { CompetencyRecordForm } from '@/features/ops/components/CompetencyRecordForm.tsx';
import { JobTypeRecordForm } from '@/features/ops/components/JobTypeRecordForm.tsx';
import { SkillRecordForm } from '@/features/ops/components/SkillRecordForm.tsx';
import { PackRecordForm } from '@/features/ops/components/PackRecordForm.tsx';
import { PlatformCompetencyRecordForm } from '@/features/ops/components/PlatformCompetencyRecordForm.tsx';
import type {
  CompetencyRow,
  DraftModel,
  JobTypeRow,
  PackRow,
  PlatformCompetencyRow,
  SkillRow,
} from '@/features/ops/domain/catalogueEditor.ts';
import type { SkillProposalSeed } from '@/features/ops/domain/skillForm.ts';
import {
  useCompetencyForm,
  useJobTypeForm,
  usePackForm,
  usePlatformCompetencyForm,
  useSkillForm,
} from '@/features/ops/hooks/useRecordForms.ts';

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

export function PlatformCompetencyFormClient({
  draft,
  row,
}: {
  draft: DraftModel;
  row?: PlatformCompetencyRow | undefined;
}) {
  return <PlatformCompetencyRecordForm draft={draft} row={row} {...usePlatformCompetencyForm(draft, row)} />;
}

export function SkillFormClient({
  draft,
  row,
  seed,
}: {
  draft: DraftModel;
  row?: SkillRow | undefined;
  seed?: SkillProposalSeed | undefined;
}) {
  return <SkillRecordForm draft={draft} row={row} seed={seed} {...useSkillForm(draft, row, seed)} />;
}
