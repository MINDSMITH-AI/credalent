'use client';

import { CatalogueEditor } from '@/features/ops/components/CatalogueEditor.tsx';
import { Families } from '@/features/ops/components/Families.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { FamiliesModel } from '@/features/ops/domain/families.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useFamiliesController } from '@/features/ops/hooks/useFamiliesController.ts';

/** The Families page: its own saves, and the shared "Change state" dialog for a family's lifecycle (AIV-P1-555). */
export function FamiliesClient({ families, draft }: { families: FamiliesModel; draft: DraftModel }) {
  const editor = useCatalogueEditorController(draft);
  return (
    <CatalogueEditor view={editor}>
      <Families view={useFamiliesController(families)} editor={editor} />
    </CatalogueEditor>
  );
}
