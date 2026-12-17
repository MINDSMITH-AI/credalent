'use client';

import { CatalogueEditor } from '@/features/ops/components/CatalogueEditor.tsx';
import { CatalogueEval } from '@/features/ops/components/CatalogueEval.tsx';
import { MasterDataSectionView } from '@/features/ops/components/MasterData.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { EvalView } from '@/features/ops/domain/catalogueEval.ts';
import type { EvalRunRow, MasterDataSection } from '@/features/ops/domain/masterData.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useCatalogueEvalController } from '@/features/ops/hooks/useCatalogueEvalController.ts';

type Props = {
  section: MasterDataSection;
  draft: DraftModel;
  evalView: EvalView;
  runs?: EvalRunRow[] | undefined;
  /** Proposed skills waiting in the review queue, on the Skills page. */
  pendingSkills?: number | undefined;
};

function LiveEval({ draft, evalView }: Pick<Props, 'draft' | 'evalView'>) {
  return <CatalogueEval eval={useCatalogueEvalController(draft, evalView)} />;
}

/** One master data page: the live version, each save applied at once. */
export function MasterDataClient({ section, draft, evalView, runs, pendingSkills }: Props) {
  const editor = useCatalogueEditorController(draft);
  return (
    <CatalogueEditor view={editor}>
      <MasterDataSectionView
        section={section}
        draft={draft}
        view={editor}
        runs={runs}
        pendingSkills={pendingSkills ?? 0}
        evalPanel={section.name === 'evaluations' && <LiveEval draft={draft} evalView={evalView} />}
      />
    </CatalogueEditor>
  );
}
