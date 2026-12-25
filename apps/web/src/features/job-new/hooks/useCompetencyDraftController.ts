import { useState, useTransition } from 'react';
import type { CatalogueContent } from '@credalent/jobs';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  catalogueChoices,
  descriptionMarks,
  morePackCompetencies,
  packCompetencies,
  redraftChange,
  rubricJson,
  skillsJson,
  summaryOf,
  tagsFor,
  withPack,
  type DraftCompetency,
  type KeptDraft,
  type DraftResult,
  type DraftRow,
  type SkillOption,
} from '../domain/draft.ts';
import { draftCompetencies } from '../services/draftCompetencies.ts';
import { duplicateRubric } from '../services/duplicateRubric.ts';
import { startFromTemplate } from '../services/startFromTemplate.ts';
import { offered, useDraftRows, withId } from './useDraftRows.ts';
import { useReplacePrompts } from './useReplacePrompts.ts';
import { useSkillTags } from './useSkillTags.ts';

/**
 * Steps 2 and 3 of Add a job: drafts competencies and suggestions from step 1's form, or copies an earlier job's or a
 * template's, into the rows the recruiter keeps and edits (`useDraftRows`), with their skill tags (`useSkillTags`), and
 * checks them before "Save job and rubric" posts them (AIV-P1-010). Nothing is saved here: the rows live in the page
 * until that save, and stay when it fails. `catalogue` is the published version the page read; pack rows record its
 * version.
 */
export function useCompetencyDraftController(
  catalogue: CatalogueContent,
  skillOptions: readonly SkillOption[] = [],
  /** Told each draft's answer, for what it read from the description (AIV-P1-670). */
  onResult?: (result: DraftResult) => void,
) {
  const [result, setResult] = useState<DraftResult>({ status: 'idle' });
  const drafted = result.status === 'drafted' ? result : null;
  const draft = useDraftRows(catalogue, drafted?.jobType ?? null);
  const { rows } = draft.view;
  const skillTags = useSkillTags(skillOptions);
  // Reading a description and copying an earlier job are each a wait; "Your description" loads only for the first (AIV-P1-697).
  const [reading, startReading] = useTransition();
  const [copyPending, startCopy] = useTransition();
  // "Add industry skills" or "Not this industry" is open: the industries to choose from show.
  const [industriesOpen, setIndustriesOpen] = useState(false);
  // The open competency (AIV-P1-698): one at a time, the edited one first; `focus` asks its name to take the focus.
  const [opened, setOpen] = useState<{ id: string | null; focus: boolean }>({ id: null, focus: false });
  // The description the shown draft was read from (AIV-P1-697): the left column marks what became each competency in it.
  const [draftedText, setDraftedText] = useState('');
  const runDraft = (data: FormData, replacing: readonly DraftRow[] = []) =>
    startReading(async () => {
      let next: DraftResult;
      try {
        next = await draftCompetencies(data);
      } catch (error) {
        // A throw would reach the error boundary and take the rows with it.
        next = { status: saveFailure(error) };
      }
      setResult(next);
      onResult?.(next);
      draft.clearIndustryUndo();
      if (next.status !== 'drafted') return;
      const posted = data.get('description');
      setDraftedText(typeof posted === 'string' ? posted.trim() : '');
      const key = next.industry?.key ?? null;
      const suggested = key ? packCompetencies(catalogue, key, next.jobType).map(offered) : [];
      const fresh = withPack(next.competencies.map(offered), suggested);
      skillTags.set(tagsFor(fresh, next.skills ?? []));
      const kept = replacing.filter((row) => !row.removed);
      draft.replace(fresh, key, replacing.length ? redraftChange(kept, next.competencies) : null);
    });
  // `template`: a role template's competencies (AIV-P1-559) instead of an earlier job's; the rows are a draft either way.
  const runCopy = (jobId: string, from: string, template = false) =>
    startCopy(async () => {
      let copied: { rows: DraftCompetency[]; skipped: number } | null;
      try {
        if (template) {
          const found = await startFromTemplate(jobId);
          copied = found && { rows: found.competencies, skipped: found.skipped };
        } else {
          const earlier = await duplicateRubric(jobId);
          copied = earlier && { rows: earlier, skipped: 0 };
        }
      } catch (error) {
        const failure = saveFailure(error);
        return setResult({ status: failure === 'saveForbidden' ? failure : 'copyFailed' });
      }
      if (!copied) return setResult({ status: 'copyFailed' });
      draft.replace(copied.rows.map(withId), null);
      setResult({ status: 'copied', from, ...(template && { template: true as const, skipped: copied.skipped }) });
    });
  const { industry } = draft.view;
  const prompts = useReplacePrompts(rows, runDraft, runCopy);
  const { editingId, onDone } = draft.view;
  const openId = editingId ?? opened.id;
  /** Opening another row ends the edit; one with a field to fix stays open instead. */
  const openRow = (id: string | null, focus: boolean) => {
    if (editingId && editingId !== id) onDone(editingId);
    setOpen({ id, focus });
  };
  return {
    result,
    ...draft.view,
    openId,
    /** The summary strip's counts and the competencies with no skill (AIV-P1-698). */
    summary: summaryOf(
      rows,
      rows.flatMap((row) => skillTags.view.forRow(row.id)),
    ),
    /** The row whose name takes the focus once it shows: chosen from the description, the summary, or just added back. */
    focusId: opened.focus ? openId : null,
    onOpen: (id: string | null) => openRow(id, false),
    onSelect: (id: string) => openRow(id, true),
    onDone: (id: string) => {
      onDone(id);
      setOpen({ id, focus: false });
    },
    ...prompts,
    /** The industries to choose from, in catalogue order. */
    ...catalogueChoices(catalogue),
    /** "More from this pack", each with Add. */
    more: industry && drafted ? morePackCompetencies(catalogue, industry, drafted.jobType, draft.allRows) : [],
    drafting: reading || copyPending,
    /** A description is being drafted from: "Your description" shows its loading state (AIV-P1-697). */
    reading,
    /** The kept competencies as the save posts them. */
    rubric: rubricJson(rows),
    /** The drafted description with each kept competency's number and the span it cites (AIV-P1-697); empty text when none. */
    description: { text: drafted ? draftedText : '', ...descriptionMarks(drafted ? draftedText : '', rows) },
    /**
     * The skill tags under each competency, as the save posts them (AIV-P1-670): each competency's group, a skill under every
     * competency it serves, and the suggestions to pick (AIV-P1-696).
     */
    skills: {
      ...skillTags.view,
      json: skillsJson(
        skillTags.tags,
        rows.filter((row) => !row.removed),
      ),
      forReview: drafted?.skillsForReview ?? 0,
    },
    industriesOpen,
    onToggleIndustries: () => setIndustriesOpen((open) => !open),
    /** Save was chosen: false blocks it (`checkForSave`). A save shows its own field errors, not the last draft's. */
    onSaving: () => {
      setResult((current) => (current.status === 'invalid' ? { status: 'idle' } : current));
      return draft.checkForSave();
    },
    /** What the kept draft holds of the rows and their skill tags (AIV-P1-481, AIV-P1-743). */
    kept: {
      rows: draft.allRows,
      typed: draft.typed,
      // Removed rows keep theirs, for Restore.
      skills: skillTags.tags.filter((tag) => draft.allRows.some((row) => row.id === tag.rowId)),
      industry,
      drafted: drafted && {
        jobType: drafted.jobType,
        industry: drafted.industry,
        leftOutNonSkill: drafted.leftOutNonSkill,
        leftOutLine: drafted.leftOutLine,
        guardNotes: drafted.guardNotes,
        // Absent at none, so a draft saved before AIV-P1-743 still reads as saved.
        ...(drafted.skillsForReview && { skillsForReview: drafted.skillsForReview }),
        ...(drafted.skillsUnavailable && { skillsUnavailable: drafted.skillsUnavailable }),
      },
      copiedFrom: result.status === 'copied' ? result.from : null,
    } satisfies Omit<KeptDraft, 'values'>,
    /** The kept draft's rows, after a refresh, and the description it was drafted from (AIV-P1-697). */
    restore: (kept: KeptDraft) => {
      draft.restore(kept);
      skillTags.set(kept.skills);
      setDraftedText(kept.values.description.trim());
      setResult(
        kept.drafted
          ? { status: 'drafted', competencies: kept.rows, ...kept.drafted }
          : kept.copiedFrom
            ? { status: 'copied', from: kept.copiedFrom }
            : { status: 'idle' },
      );
    },
  };
}
