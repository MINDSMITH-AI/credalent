'use client';

import { CatalogueEditor } from '@/features/ops/components/CatalogueEditor.tsx';
import { CatalogueEval, RunEvalButton } from '@/features/ops/components/CatalogueEval.tsx';
import { EvalRuns } from '@/features/ops/components/MasterData.tsx';
import { MasterDataFooter } from '@/features/ops/components/MasterDataFrame.tsx';
import {
  CompetenciesList,
  JobTypesList,
  KitCompetenciesList,
  PacksList,
  RegionsList,
  SkillsList,
} from '@/features/ops/components/MasterDataLists.tsx';
import type { DraftModel, EditorViewModel, PackRow } from '@/features/ops/domain/catalogueEditor.ts';
import type { EvalView } from '@/features/ops/domain/catalogueEval.ts';
import type { EvalRunRow, MasterDataSection } from '@/features/ops/domain/masterData.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useCatalogueEvalController } from '@/features/ops/hooks/useCatalogueEvalController.ts';
import { useMasterListController } from '@/features/ops/hooks/useMasterListController.ts';

type Props = {
  section: MasterDataSection;
  draft: DraftModel;
  evalView: EvalView;
  runs?: EvalRunRow[] | undefined;
  readOnly?: boolean;
};
type ListProps = { draft: DraftModel; view: EditorViewModel };

// Each list with its own search, filters and pages (AIV-P1-683); the text a search looks in follows each row.
function JobTypes({ draft, view }: ListProps) {
  const family = (key: string | null) => draft.familyOptions.find((f) => f.key === key)?.label ?? '';
  const list = useMasterListController(draft.jobTypeEntries, (r) => `${r.label} ${r.key} ${family(r.family)}`);
  return <JobTypesList draft={draft} view={view} list={list} />;
}
function Competencies({ draft, view }: ListProps) {
  const list = useMasterListController(draft.competencyEntries, (r) => `${r.name} ${r.key}`);
  return <CompetenciesList view={view} list={list} />;
}
function Skills({ draft, view }: ListProps) {
  const list = useMasterListController(
    draft.skillEntries,
    (r) => [r.name, r.key, ...r.aliases.map((a) => a.alias)].join(' '),
    (r) => r.category,
  );
  return <SkillsList view={view} list={list} />;
}
function Packs({ draft, view }: ListProps) {
  return <PacksList view={view} list={useMasterListController(draft.packs, (r) => `${r.label} ${r.key}`)} />;
}
function Kit({ pack, view }: { pack: PackRow; view: EditorViewModel }) {
  return (
    <KitCompetenciesList pack={pack} view={view} list={useMasterListController(pack.competencies, (r) => r.name)} />
  );
}
function Regions({ draft, view }: ListProps) {
  const list = useMasterListController(draft.regionEntries, (r) => `${r.label} ${r.key}`);
  return <RegionsList draft={draft} view={view} list={list} />;
}
// The footer bar sits outside the editor's frame, as the page's last block, so it reaches the window's bottom.
function Evaluations({
  draft,
  evalView,
  runs,
  view,
}: Pick<Props, 'draft' | 'evalView' | 'runs'> & { view: EditorViewModel }) {
  const model = useCatalogueEvalController(draft, evalView);
  return (
    <>
      <CatalogueEditor view={view}>
        <CatalogueEval eval={model} />
        <EvalRuns runs={runs ?? []} />
      </CatalogueEditor>
      <MasterDataFooter>
        <RunEvalButton eval={model} />
      </MasterDataFooter>
    </>
  );
}

/** One master data list page: the live version, each state change applied at once. */
export function MasterDataClient({ section, draft, evalView, runs, readOnly }: Props) {
  const view = useCatalogueEditorController(draft, undefined, readOnly);
  const pack = section.name === 'pack' ? draft.packs.find((p) => p.key === section.key) : undefined;
  if (section.name === 'evaluations') return <Evaluations draft={draft} evalView={evalView} runs={runs} view={view} />;
  return (
    <CatalogueEditor view={view}>
      {section.name === 'job-types' && <JobTypes draft={draft} view={view} />}
      {section.name === 'competencies' && <Competencies draft={draft} view={view} />}
      {section.name === 'skills' && <Skills draft={draft} view={view} />}
      {section.name === 'industry-packs' && <Packs draft={draft} view={view} />}
      {pack && <Kit pack={pack} view={view} />}
      {section.name === 'regions' && <Regions draft={draft} view={view} />}
    </CatalogueEditor>
  );
}
