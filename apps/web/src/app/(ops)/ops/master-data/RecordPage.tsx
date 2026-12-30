import { needsSecondPerson } from '@credalent/ops';
import type { ReactNode } from 'react';
import { EditorHeader } from '@/features/ops/components/MasterDataFrame.tsx';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import type { EntryStatus } from '@/features/ops/domain/catalogueEditor.ts';
import { catalogueEditorView, catalogueUsage, platformOperator } from '@/server/operator';

/** The live catalogue every record form is opened on. Operators only: anyone else gets a 403 before anything is read. */
export async function recordModel() {
  const { role } = await platformOperator('master_data.view');
  const [view, usage] = await Promise.all([
    catalogueEditorView(),
    // A failed usage read leaves the form working; the Archive dialog then says the count is not yet available, never a wrong zero.
    catalogueUsage().catch(() => undefined),
  ]);
  // Whether a save only asks a second person, so each form's button says so (AIV-P2-200).
  return tablesModel(view, usage, needsSecondPerson(role, 'master_data.publish'));
}

/** An editor page: its header (EditorHeader, from the mockups) above the form. `record` is absent while adding. */
export function RecordPage({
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
  return (
    <>
      <EditorHeader title={title} trail={trail} record={record} />
      {children}
    </>
  );
}
