'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';
import { CatalogueEditor } from '@/features/ops/components/CatalogueEditor.tsx';
import { Families } from '@/features/ops/components/Families.tsx';
import { MasterDataFooter } from '@/features/ops/components/MasterDataFrame.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { FamiliesModel } from '@/features/ops/domain/families.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useFamiliesController } from '@/features/ops/hooks/useFamiliesController.ts';
import { useMasterListController } from '@/features/ops/hooks/useMasterListController.ts';

/** The Families page: its own saves, and the shared "Change state" dialog for a family's lifecycle (AIV-P1-555). */
export function FamiliesClient({
  families,
  draft,
  readOnly = false,
}: {
  families: FamiliesModel;
  draft: DraftModel;
  /** The role may only read master data: no Add family, no Edit and no Change state. */
  readOnly?: boolean;
}) {
  const t = useTranslations('ops.catalogue');
  const editor = useCatalogueEditorController(draft, undefined, readOnly);
  const list = useMasterListController(families.families, (r) =>
    [r.label, r.key, ...r.roles.map((role) => role.label)].join(' '),
  );
  const view = useFamiliesController(families);
  // The footer bar sits outside the editor's frame, as the page's last block, so it reaches the window's bottom.
  return (
    <>
      <CatalogueEditor view={editor}>
        <Families view={view} editor={editor} list={list} />
      </CatalogueEditor>
      {!readOnly && (
        <MasterDataFooter>
          <Button variant="primary" onClick={view.onAdd}>
            {t('list.add.families')}
          </Button>
        </MasterDataFooter>
      )}
    </>
  );
}
