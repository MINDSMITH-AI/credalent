'use client';

import { CatalogueEditor, StartDraft } from '@/features/ops/components/CatalogueEditor.tsx';
import { CatalogueEval } from '@/features/ops/components/CatalogueEval.tsx';
import { CataloguePublish } from '@/features/ops/components/CataloguePublish.tsx';
import { MasterDataSectionView } from '@/features/ops/components/MasterData.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { EvalView } from '@/features/ops/domain/catalogueEval.ts';
import type { EvalRunRow, MasterDataSection } from '@/features/ops/domain/masterData.ts';
import {
  useCatalogueEditorController,
  useStartDraftController,
} from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useCatalogueEvalController } from '@/features/ops/hooks/useCatalogueEvalController.ts';
import { useCataloguePublishController } from '@/features/ops/hooks/useCataloguePublishController.ts';

type Props = {
  section: MasterDataSection;
  publishedVersion: number;
  draft: DraftModel;
  evalView: EvalView;
  runs?: EvalRunRow[] | undefined;
};

function Draft({ section, publishedVersion, draft, evalView, runs }: Props) {
  const editor = useCatalogueEditorController(draft);
  const publish = useCataloguePublishController(draft, publishedVersion, evalView);
  return (
    <CatalogueEditor publishedVersion={publishedVersion} view={editor} actions={<CataloguePublish model={publish} />}>
      <MasterDataSectionView
        section={section}
        draft={draft}
        view={editor}
        runs={runs}
        evalPanel={section.name === 'evaluations' && <DraftEval draft={draft} evalView={evalView} />}
      />
    </CatalogueEditor>
  );
}

function DraftEval({ draft, evalView }: Pick<Props, 'draft' | 'evalView'>) {
  return <CatalogueEval eval={useCatalogueEvalController(draft, evalView)} />;
}

function Published({ section, publishedVersion, draft, runs }: Props) {
  const start = useStartDraftController();
  return (
    <div className="flex flex-col gap-6">
      <StartDraft version={publishedVersion} {...start} />
      <MasterDataSectionView section={section} draft={draft} runs={runs} />
    </div>
  );
}

/** One master data page: the open draft, editable, or the published version with "Start a draft". */
export function MasterDataClient({ editing, ...props }: Props & { editing: boolean }) {
  return editing ? <Draft {...props} /> : <Published {...props} />;
}
